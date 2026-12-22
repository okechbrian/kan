"""Disposable Windows runner only. Connect to the fixture build's loopback WebView."""
import subprocess
import time
from pathlib import Path
from urllib.request import urlopen

OUT = Path(__file__).resolve().parents[1] / "clients/windows/out"


def powershell(command):
    subprocess.run(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command",
                    "$ErrorActionPreference='Stop'; " + command], check=True, cwd=OUT)


def launch(playwright, version, install=True):
    if install:
        powershell(f"Add-AppxPackage -Path .\\KanFixture-{version}.msix")
    powershell(f"""
        $pkg = Get-AppxPackage -Name Pwata.KanFixture
        if ($pkg.Version -ne '{version}') {{ throw 'Unexpected package version' }}
        Start-Process -FilePath (Join-Path $pkg.InstallLocation 'Kan.exe')
    """)
    for _ in range(90):
        try:
            with urlopen("http://127.0.0.1:9223/json/version", timeout=1):
                break
        except OSError:
            time.sleep(1)
    else:
        raise RuntimeError("Installed fixture did not start WebView2")
    browser = playwright.chromium.connect_over_cdp("http://127.0.0.1:9223")
    context = browser.contexts[0]
    context.set_default_timeout(60000)
    page = context.pages[0] if context.pages else context.wait_for_event("page")
    page.on("pageerror", lambda error: print("WebView error", error, flush=True))
    return browser, context, page


def close(browser):
    browser.close()
    powershell("""
        $app = Get-Process Kan
        if (!$app.CloseMainWindow() -or !$app.WaitForExit(30000)) { throw 'Window did not close' }
    """)
    for _ in range(30):
        try:
            with urlopen("http://127.0.0.1:9223/json/version", timeout=1):
                time.sleep(1)
        except OSError:
            return
    raise RuntimeError("WebView2 did not exit")
