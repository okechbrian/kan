using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal sealed class Till : Form
{
#if FIXTURE
    const string Origin = "http://127.0.0.1:3119";
    const string Profile = "KanFixture";
    const string Arguments = "--remote-debugging-port=9223";
#else
    const string Origin = "https://kan-sme.vercel.app";
    const string Profile = "KanPreview";
    const string Arguments = "";
#endif
    static bool Allowed(string address) =>
        Uri.TryCreate(address, UriKind.Absolute, out var uri) &&
        uri.UserInfo.Length == 0 && uri.GetLeftPart(UriPartial.Authority) == Origin;

    [STAThread]
    static int Main(string[] args)
    {
        if (args is ["--check-policy"])
            return Allowed(Origin + "/pos") && !Allowed(Origin + ".invalid/")
                && !Allowed(Origin + "@example.org/") && !Allowed("file:///C:/")
                && !Allowed("javascript:void(0)") && !Allowed("http://kan-sme.vercel.app/") ? 0 : 1;
        using var mutex = new Mutex(true, @"Local\" + Profile, out bool first);
        if (!first) return 0;
        ApplicationConfiguration.Initialize();
        Application.Run(new Till());
        return 0;
    }

    readonly Button retry = new() {
        Dock = DockStyle.Fill, Visible = false, Text = "Reopen Kan\n\nConnect for first setup. Check Sales before retrying checkout.\nKeep the app installed to protect unsynced sales.\n\nTry again"
    };
    WebView2? browser;

    Till()
    {
        Text = "Kan Test — Windows preview";
        MinimumSize = new Size(640, 480);
        WindowState = FormWindowState.Maximized;
        Controls.Add(retry);
        retry.Click += async (_, _) => await OpenTill();
        Shown += async (_, _) => await OpenTill();
    }

    async Task OpenTill()
    {
        retry.Visible = false;
        browser?.Dispose();
        var view = browser = new WebView2 { Dock = DockStyle.Fill };
        Controls.Add(view);
        try
        {
            var folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                Profile, "WebView2");
            var env = await CoreWebView2Environment.CreateAsync(null, folder, new CoreWebView2EnvironmentOptions(Arguments));
            await view.EnsureCoreWebView2Async(env);
            var core = view.CoreWebView2;
            core.Settings.AreHostObjectsAllowed = false;
            core.Settings.IsWebMessageEnabled = false;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.IsStatusBarEnabled = false;
            core.NavigationStarting += (_, e) => e.Cancel = !Allowed(e.Uri);
            core.FrameNavigationStarting += (_, e) => e.Cancel = !Allowed(e.Uri);
            core.NewWindowRequested += (_, e) => e.Handled = true;
            core.PermissionRequested += (_, e) => e.State = CoreWebView2PermissionState.Deny;
            core.DownloadStarting += (_, e) => e.Cancel = !Allowed(e.DownloadOperation.Uri)
                && !e.DownloadOperation.Uri.StartsWith("blob:" + Origin + "/", StringComparison.Ordinal);
            core.NavigationCompleted += (_, e) => {
                if (!e.IsSuccess && e.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled)
                    Recover(view);
            };
            core.ProcessFailed += (_, e) => {
                if (e.ProcessFailedKind is CoreWebView2ProcessFailedKind.BrowserProcessExited
                    or CoreWebView2ProcessFailedKind.RenderProcessExited) Recover(view);
            };
            core.Navigate(Origin + "/pos");
        }
        catch (Exception) { Recover(view); }
    }

    void Recover(WebView2 view)
    {
        if (IsDisposed || view != browser) return;
        view.Visible = false;
        retry.Visible = true;
        retry.BringToFront();
    }
}
