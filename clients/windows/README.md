# Kan Test for Windows x64

This is a preview for a disposable Windows 11 test account with the Evergreen WebView2 runtime. It opens https://kan-sme.vercel.app/pos. The preview connects to the real service. Do not use merchant data. Browser, Android and desktop profiles are separate. Pair only a dedicated test branch. Do not record the same transaction on two devices.

## Try the preview

Download Kan-Windows-preview-x64 from a successful Windows preview run. The MSIX has a temporary self-signed test signature. Windows does not trust it by default. Use a disposable test machine only. Verify the artifact source and signing certificate before allowing the test certificate in Local Machine → Trusted People. Never add it to Trusted Root. Do not change trust settings on shop computers. Each CI run creates a new test certificate, so use packages from the same run for acceptance. The certificate expires after 14 days.

Open the MSIX with App Installer, select Install and launch Kan Test. Connect for the first setup, then open More → Install Kan and wait for offline readiness. Keep backups outside the app. Before updating, finish checkout, check Sales, sync and export a backup. Close Kan and install the higher version in place. Never uninstall, reset or clear WebView2 storage with pending sales. On failed startup check connectivity and the WebView2 runtime, then retry and check Sales before entering anything again. If an update fails, keep the existing installation and issue a higher fixed version.

## Build and verify

Use .NET 10, the Windows SDK and PowerShell. Run `dotnet build -c Release` in clients/windows. With a trusted test certificate whose subject is CN=Kan Test in the current user's personal store, run `.\package.ps1 -Thumbprint <thumbprint> -Version 1.0.0.0` once in a clean checkout. Pass -Feed with an HTTPS directory ending in / to generate a nonblocking .appinstaller file. Publish the versioned MSIX first, then the descriptor at its declared address. Install via that descriptor to enable Windows update checks. A standalone MSIX does not subscribe to the feed.

The disposable runner tests a separate Pwata.KanFixture identity on loopback with no production access. Only that build enables the automation port. It rejects cloud API requests, drops connections during offline checks and compares the books before and after an in-place update. Neither the fixture nor private key is uploaded. The preview artifact uses the real Kan origin. Automated checks exercise MSIX upgrades directly. Trusted distribution, live automatic feed delivery and real shop acceptance remain pending.
