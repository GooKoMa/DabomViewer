// 다봄 뷰어 - Windows 탐색기 미리 보기 창 처리기 (IPreviewHandler)
//
// 동작: 탐색기(prevhost.exe)가 이 COM 개체를 불러오면, 같은 설치 폴더의 DabomViewer.exe를
// "--render-preview <파일> <캐시폴더>" 로 숨겨서 실행해 문서 앞부분을 PNG로 받아 와 보여 준다.
// 한 번 만든 미리 보기는 (경로, 수정 시각, 크기)를 키로 캐시해서 다음부터는 바로 뜬다.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace Dabom.Preview
{
    [StructLayout(LayoutKind.Sequential)]
    public struct RECT
    {
        public int left, top, right, bottom;
        public Rectangle ToRectangle() => Rectangle.FromLTRB(left, top, right, bottom);
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct MSG
    {
        public IntPtr hwnd;
        public int message;
        public IntPtr wParam;
        public IntPtr lParam;
        public int time;
        public int pt_x;
        public int pt_y;
    }

    [ComImport, Guid("8895b1c6-b41f-4c1c-a562-0d564250836f"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IPreviewHandler
    {
        void SetWindow(IntPtr hwnd, ref RECT rect);
        void SetRect(ref RECT rect);
        void DoPreview();
        void Unload();
        void SetFocus();
        void QueryFocus(out IntPtr phwnd);
        [PreserveSig] uint TranslateAccelerator(ref MSG pmsg);
    }

    [ComImport, Guid("fec87aaf-35f9-447a-adb7-20234491401a"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IPreviewHandlerFrame
    {
        void GetWindowContext(IntPtr pinfo);
        [PreserveSig] uint TranslateAccelerator(ref MSG pmsg);
    }

    [ComImport, Guid("b7d14566-0509-4cce-a71f-0a554233bd9b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IInitializeWithFile
    {
        void Initialize([MarshalAs(UnmanagedType.LPWStr)] string pszFilePath, uint grfMode);
    }

    [ComImport, Guid("b824b49d-22ac-4161-ac8a-9916e8fa3f7f"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IInitializeWithStream
    {
        void Initialize(IStream pstream, uint grfMode);
    }

    [ComImport, Guid("fc4801a3-2ba9-11cf-a229-00aa003d7352"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IObjectWithSite
    {
        void SetSite([In, MarshalAs(UnmanagedType.IUnknown)] object pUnkSite);
        void GetSite(ref Guid riid, [MarshalAs(UnmanagedType.IUnknown)] out object ppvSite);
    }

    [ComImport, Guid("00000114-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IOleWindow
    {
        void GetWindow(out IntPtr phwnd);
        void ContextSensitiveHelp([MarshalAs(UnmanagedType.Bool)] bool fEnterMode);
    }

    [ComImport, Guid("196bf9a5-b346-4ef0-aa1e-5dcdb76768b1"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IPreviewHandlerVisuals
    {
        void SetBackgroundColor(int color);
        void SetFont(IntPtr plf);
        void SetTextColor(int color);
    }

    [ComVisible(true)]
    [Guid("6F0C3E1B-7D2A-4C55-9A8E-3B1D5C7E9A21")]
    [ClassInterface(ClassInterfaceType.None)]
    [ProgId("DabomViewer.PreviewHandler")]
    public sealed class PreviewHandler : IPreviewHandler, IInitializeWithFile, IInitializeWithStream,
        IObjectWithSite, IOleWindow, IPreviewHandlerVisuals
    {
        const uint S_OK = 0, S_FALSE = 1;
        const int RenderTimeoutMs = 45000;

        [DllImport("user32.dll")] static extern IntPtr SetParent(IntPtr child, IntPtr parent);
        [DllImport("user32.dll")] static extern IntPtr GetFocus();

        string _path;            // 미리 볼 파일 (스트림으로 받은 경우 임시 복사본)
        string _tempCopy;        // 스트림 복사본 (Unload 때 지움)
        IntPtr _parent;
        Rectangle _bounds;
        object _site;
        ViewerPanel _view;
        Process _proc;
        int _generation;
        Color _back = Color.FromArgb(0xEE, 0xF0, 0xF3);

        // ------------------------------------------------------------ 초기화
        public void Initialize(string pszFilePath, uint grfMode)
        {
            _path = pszFilePath;
        }

        public void Initialize(IStream pstream, uint grfMode)
        {
            // 탐색기가 경로 대신 스트림을 줄 때: 임시 파일로 복사해서 다봄 뷰어에 넘긴다
            pstream.Stat(out System.Runtime.InteropServices.ComTypes.STATSTG st, 0);
            string name = st.pwcsName ?? "";
            string ext = Path.GetExtension(name);
            var buf = new byte[81920];
            var dir = Path.Combine(CacheRoot(), "streams");
            Directory.CreateDirectory(dir);
            string tmp = Path.Combine(dir, Guid.NewGuid().ToString("N"));
            using (var fs = File.Create(tmp))
            {
                IntPtr pRead = Marshal.AllocCoTaskMem(4);
                try
                {
                    while (true)
                    {
                        pstream.Read(buf, buf.Length, pRead);
                        int n = Marshal.ReadInt32(pRead);
                        if (n <= 0) break;
                        fs.Write(buf, 0, n);
                    }
                }
                finally { Marshal.FreeCoTaskMem(pRead); }
            }
            Marshal.ReleaseComObject(pstream);
            if (string.IsNullOrEmpty(ext)) ext = SniffExtension(tmp);
            string final = tmp + ext;
            File.Move(tmp, final);
            _tempCopy = final;
            _path = final;
        }

        static string SniffExtension(string file)
        {
            var head = new byte[8];
            using (var fs = File.OpenRead(file)) fs.Read(head, 0, head.Length);
            if (head[0] == 0x25 && head[1] == 0x50 && head[2] == 0x44 && head[3] == 0x46) return ".pdf";
            if (head[0] == 0xD0 && head[1] == 0xCF && head[2] == 0x11 && head[3] == 0xE0) return ".hwp";
            if (head[0] == 0x50 && head[1] == 0x4B)
            {
                // ZIP: 안의 폴더 이름으로 종류를 추정
                string s = Encoding.ASCII.GetString(File.ReadAllBytes(file).Take(200000).ToArray());
                if (s.Contains("Contents/section")) return ".hwpx";
                if (s.Contains("word/")) return ".docx";
                if (s.Contains("xl/")) return ".xlsx";
                if (s.Contains("ppt/")) return ".pptx";
            }
            return ".txt";
        }

        // ------------------------------------------------------------ 창 연결
        public void SetWindow(IntPtr hwnd, ref RECT rect)
        {
            _parent = hwnd;
            _bounds = rect.ToRectangle();
            EnsureView();
            SetParent(_view.Handle, _parent);
            _view.Bounds = _bounds;
        }

        public void SetRect(ref RECT rect)
        {
            _bounds = rect.ToRectangle();
            if (_view != null) _view.Bounds = _bounds;
        }

        void EnsureView()
        {
            if (_view != null) return;
            _view = new ViewerPanel { BackColor = _back, Visible = false };
            var _ = _view.Handle; // 이 스레드(탐색기 UI 스레드)에서 창 핸들을 만든다
        }

        // ------------------------------------------------------------ 미리 보기
        public void DoPreview()
        {
            EnsureView();
            if (_parent != IntPtr.Zero) { SetParent(_view.Handle, _parent); _view.Bounds = _bounds; }
            _view.Visible = true;
            _view.ShowMessage("미리 보기를 만드는 중…");
            int gen = ++_generation;
            string file = _path;
            var view = _view;
            ThreadPool.QueueUserWorkItem(_ =>
            {
                List<string> pngs = null;
                string error = null;
                try { pngs = Render(file, out error); }
                catch (Exception ex) { error = ex.Message; }
                try
                {
                    view.BeginInvoke((Action)(() =>
                    {
                        if (gen != _generation || view.IsDisposed) return;
                        if (pngs != null && pngs.Count > 0) view.ShowImages(pngs);
                        else view.ShowMessage("미리 보기를 만들 수 없습니다.\r\n" + (error ?? ""));
                    }));
                }
                catch (InvalidOperationException) { /* 이미 닫힘 */ }
            });
        }

        static string CacheRoot()
        {
            string root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "DabomViewer", "PreviewCache");
            Directory.CreateDirectory(root);
            return root;
        }

        static string ViewerExe()
        {
            string dir = Path.GetDirectoryName(typeof(PreviewHandler).Assembly.Location);
            string exe = Path.GetFullPath(Path.Combine(dir, "..", "DabomViewer.exe"));
            if (File.Exists(exe)) return exe;
            exe = Path.Combine(dir, "DabomViewer.exe");
            return File.Exists(exe) ? exe : null;
        }

        static string Quote(string s) => "\"" + s.Replace("\"", "\\\"") + "\"";

        List<string> Render(string file, out string error)
        {
            error = null;
            var fi = new FileInfo(file);
            if (!fi.Exists) { error = "파일을 찾을 수 없습니다."; return null; }
            string key;
            using (var sha = SHA1.Create())
            {
                var raw = Encoding.UTF8.GetBytes($"v1|{fi.FullName.ToLowerInvariant()}|{fi.LastWriteTimeUtc.Ticks}|{fi.Length}");
                key = BitConverter.ToString(sha.ComputeHash(raw)).Replace("-", "").Substring(0, 24);
            }
            string outDir = Path.Combine(CacheRoot(), key);
            if (!File.Exists(Path.Combine(outDir, "done.txt")))
            {
                string exe = ViewerExe();
                if (exe == null) { error = "DabomViewer.exe를 찾을 수 없습니다. 다봄 뷰어를 다시 설치하세요."; return null; }
                if (Directory.Exists(outDir)) { try { Directory.Delete(outDir, true); } catch { } }
                var psi = new ProcessStartInfo(exe, $"--render-preview {Quote(fi.FullName)} {Quote(outDir)}")
                {
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    WindowStyle = ProcessWindowStyle.Hidden,
                    WorkingDirectory = Path.GetDirectoryName(exe),
                };
                var p = Process.Start(psi);
                _proc = p;
                if (!p.WaitForExit(RenderTimeoutMs))
                {
                    try { p.Kill(); } catch { }
                    error = "시간이 너무 오래 걸립니다.";
                    return null;
                }
                _proc = null;
                string errFile = Path.Combine(outDir, "error.txt");
                if (File.Exists(errFile)) { error = File.ReadAllText(errFile, Encoding.UTF8); return null; }
                PruneCache();
            }
            var pngs = Directory.Exists(outDir)
                ? Directory.GetFiles(outDir, "page-*.png").OrderBy(f => f, StringComparer.Ordinal).ToList()
                : new List<string>();
            if (pngs.Count == 0) error = "결과 이미지가 없습니다.";
            return pngs;
        }

        // 캐시가 300개를 넘으면 오래된 것부터 지운다
        static void PruneCache()
        {
            try
            {
                var dirs = new DirectoryInfo(CacheRoot()).GetDirectories().Where(d => d.Name != "streams")
                    .OrderByDescending(d => d.LastWriteTimeUtc).ToList();
                foreach (var d in dirs.Skip(300)) { try { d.Delete(true); } catch { } }
            }
            catch { }
        }

        public void Unload()
        {
            _generation++;
            try { if (_proc != null && !_proc.HasExited) _proc.Kill(); } catch { }
            _proc = null;
            if (_view != null)
            {
                _view.Visible = false;
                _view.Clear();
            }
            if (_tempCopy != null) { try { File.Delete(_tempCopy); } catch { } _tempCopy = null; }
        }

        // ------------------------------------------------------------ 포커스 / 키
        public void SetFocus() { _view?.Focus(); }
        public void QueryFocus(out IntPtr phwnd) { phwnd = GetFocus(); }
        public uint TranslateAccelerator(ref MSG pmsg)
        {
            if (_site is IPreviewHandlerFrame frame) return frame.TranslateAccelerator(ref pmsg);
            return S_FALSE;
        }

        // ------------------------------------------------------------ 사이트 / 창
        public void SetSite(object pUnkSite) { _site = pUnkSite; }
        public void GetSite(ref Guid riid, out object ppvSite) { ppvSite = _site; }
        public void GetWindow(out IntPtr phwnd) { phwnd = _view != null ? _view.Handle : IntPtr.Zero; }
        public void ContextSensitiveHelp(bool fEnterMode) { }

        // ------------------------------------------------------------ 탐색기 색상
        public void SetBackgroundColor(int color)
        {
            _back = Color.FromArgb(color & 0xFF, (color >> 8) & 0xFF, (color >> 16) & 0xFF);
            if (_view != null) _view.BackColor = _back;
        }
        public void SetFont(IntPtr plf) { }
        public void SetTextColor(int color)
        {
            if (_view != null) _view.ForeColor = Color.FromArgb(color & 0xFF, (color >> 8) & 0xFF, (color >> 16) & 0xFF);
        }
    }

    // 세로로 이어 붙인 PNG를 창 폭에 맞춰 보여 주는 스크롤 패널
    internal sealed class ViewerPanel : Panel
    {
        readonly Label _msg;
        readonly List<PictureBox> _boxes = new List<PictureBox>();

        public ViewerPanel()
        {
            AutoScroll = true;
            DoubleBuffered = true;
            _msg = new Label
            {
                Dock = DockStyle.Fill,
                TextAlign = ContentAlignment.MiddleCenter,
                Font = new Font("Malgun Gothic", 10f),
                ForeColor = Color.FromArgb(0x55, 0x5B, 0x66),
            };
            Controls.Add(_msg);
        }

        public void ShowMessage(string text)
        {
            Clear();
            _msg.Text = text;
            _msg.Visible = true;
        }

        public void ShowImages(IList<string> files)
        {
            Clear();
            _msg.Visible = false;
            SuspendLayout();
            foreach (var f in files)
            {
                Image img;
                using (var fs = new FileStream(f, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
                using (var tmp = Image.FromStream(fs))
                    img = new Bitmap(tmp); // 파일 잠금 없이 메모리로
                var pb = new PictureBox { Image = img, SizeMode = PictureBoxSizeMode.Zoom, Margin = Padding.Empty, BackColor = Color.White };
                _boxes.Add(pb);
                Controls.Add(pb);
            }
            ResumeLayout();
            LayoutImages();
        }

        public void Clear()
        {
            foreach (var pb in _boxes)
            {
                Controls.Remove(pb);
                pb.Image?.Dispose();
                pb.Dispose();
            }
            _boxes.Clear();
            AutoScrollPosition = Point.Empty;
        }

        protected override void OnResize(EventArgs e)
        {
            base.OnResize(e);
            LayoutImages();
        }

        void LayoutImages()
        {
            if (_boxes.Count == 0) return;
            int pad = 6;
            int w = Math.Max(50, ClientSize.Width - pad * 2 - (VerticalScroll.Visible ? 0 : SystemInformation.VerticalScrollBarWidth));
            int y = pad + AutoScrollPosition.Y;
            foreach (var pb in _boxes)
            {
                int h = (int)Math.Round((double)pb.Image.Height * w / pb.Image.Width);
                pb.SetBounds(pad, y, w, h);
                y += h;
            }
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing) Clear();
            base.Dispose(disposing);
        }
    }
}
