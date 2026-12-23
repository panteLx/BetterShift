# Stable Android APK signing and update notifications

## Why the signing key must stay the same

Android installs an update over an existing app only if **the application ID and signing certificate match**. The application ID remains `com.bettershift.offline`. The old preview APK was **debug-signed** using an ephemeral GitHub Actions runner key, and cannot be updated in place with the new release-signed APK. Resolve and synchronize all offline changes, then uninstall the old preview before installing the first release-signed APK. This deletes the old app-private offline database.

Once the first release-signed APK is installed, **keep the keystore and alias unchanged for all future releases**. Back up the keystore and passwords securely, not in GitHub source control or ChatGPT messages. Losing the private key means the current installed app cannot receive an in-place APK update signed with a different key.

## Generate a persistent release key on Windows

Run in Windows PowerShell from a secure folder. Java 17's `keytool` must be available:

```powershell
keytool -genkeypair -v -keystore bettershift-release.jks -alias bettershift -keyalg RSA -keysize 3072 -validity 10000
```

Set the keystore password and key password when prompted. **Do not commit the keystore**.

Convert the keystore bytes to a GitHub secret value (copies it to your clipboard):

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes((Resolve-Path ./bettershift-release.jks))) | Set-Clipboard
```

Open your GitHub repository → **Settings → Secrets and variables → Actions → New repository secret**. Add:

| Secret name | Value |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | Base64 keystore bytes from clipboard |
| `ANDROID_KEYSTORE_PASSWORD` | Keystore password |
| `ANDROID_KEY_ALIAS` | `bettershift` (or your actual alias) |
| `ANDROID_KEY_PASSWORD` | Private-key password |

Use secret values, not plain variables. The GitHub workflow decodes the keystore into the temporary runner directory and deletes it afterward.

## Publish updates

- On each Android source push to `main`, GitHub Actions builds an installable **debug artifact** and (if all four secrets are present) a **release-signed APK**.
- Signed builds are published under **GitHub Releases** with three assets: `BetterShift-Android-signed.apk`, `BetterShift-Android-version.txt`, and `BetterShift-Android-sha256.txt`.
- When an ordinary BetterShift GitHub release is published, the same workflow attaches the signed Android APK and version files to that release. Android-tagged releases are excluded from this trigger to avoid a loop.
- In-app update checking reads only the public GitHub releases index and looks for the **signed** APK plus its version metadata. If a newer `versionCode` exists, the app offers an explicit download link. Android performs the actual package-signature verification during installation.
- If the four secrets are missing, the debug build still succeeds but **no signed release is published**. This is intentional; unsigned releases cannot reliably upgrade earlier installations.
- On the device, open **Settings → Check for APK updates** for an immediate check. Automatic checking runs when the offline screen opens, no more than once every 12 hours after a successful check.

The update checker needs public read access to the GitHub releases. A private repository's release assets will not be available to an unauthenticated APK updater. It does not embed GitHub credentials.

## Offline self-signup behavior

The Android offline calendar caches `signups` from BetterShift's shift-list API. When a calendar permits self-signup, tapping a shift offers **Sign up for shift** or **Withdraw my signup**. The choice is persisted in the local SQLite `signup_outbox` until the app reconnects. The outbox keeps the user's *desired final membership state*, so multiple offline toggles collapse into one queued operation.

On reconnect, the app first reads the current server signup list. If it already matches the requested state, the queue entry is discarded without an extra mutation. Otherwise, the app calls the existing BetterShift signup/withdraw API using the user's signed-in session cookie; the server remains authoritative for permissions and capacity. Server rejections are retained as conflicts, not silently dropped.

This supports **self-signup and self-withdrawal only in the offline native UI**. Signing up coworkers, assigning staff, and advanced member management remain available in the original web interface when online. A locally created shift must be synchronized to obtain its server ID before signup can be queued. The server must already support the existing `/api/shifts/{id}/signups` endpoints; a legacy server that lacks them cannot accept signup changes.

## Security and scope

Never publish your signing keystore, passwords, or credentials as artifacts. The app doesn't automatically install files; it opens GitHub's official browser download page and lets Android verify the APK. Offline data is stored in app-private SQLite (currently not encrypted at rest). Use HTTPS for remote BetterShift servers. Capacity and permission validation cannot happen while disconnected and is performed by the server on replay.
