# BetterShift Android — offline WebView (0.6.2 preview)

The app opens the **actual BetterShift web dashboard** from your configured self-hosted server. It does not duplicate the React calendar, dialogs, themes, fonts or icons in a native UI. Android launcher artwork is copied from the repository's original BetterShift PNG during the build.

## Installation and first offline session

1. For stable installation, configure the permanent signing key following [SIGNING.md](SIGNING.md) and download the signed release APK. Debug APKs are available as GitHub Actions artifacts for testing.
2. On Android 8.0+, install the APK and use an up-to-date Android System WebView. Android may request permission to install an APK from your chosen source.
3. Enter your server address (HTTPS recommended; trusted LAN HTTP also works). Sign in using the original web login.
4. While connected, open each calendar you intend to use offline. Visit the shift dialogs and other views you need so their data and lazily loaded resources are available in the cache.
5. Disconnect the network. The same dashboard stays open. Supported changes appear immediately in the original web UI and are durably saved on the device. A small themed status chip displays pending or conflicting changes.
6. Reconnect to the **same server and account**. While the WebView is open or resumed, the queue automatically synchronizes, and normal dashboard polling refreshes the latest server data.

There is no new server endpoint or Docker image requirement for this transport: it uses the existing scheduler and Better Auth session endpoints. An older instance must already expose the API capabilities that a specific action needs. Exact online UI always follows the version installed on that server.

## Offline scope and safeguards

- The native resource cache stores the root dashboard HTML and same-origin Next.js static assets, including official styles and icons. It does not cache redirects, login pages, admin pages, or arbitrary private API responses.
- The injected WebView transport stores supported authenticated read responses and an account-specific IndexedDB outbox. Offline shift creation, editing, deletion, preset stamping, signup and withdrawal use the same original web controls. Coworker signup requests require the appropriate cached permission and server permission on replay.
- The transport keeps the full original request body, including custom-field and segment values where the server supports them. Server validation remains authoritative.
- New local shifts receive temporary IDs and dependent queued changes are mapped to server IDs after creation. Replayed edits and deletes compare the server's updatedAt to the cached version, and signups check current membership before sending.
- A lost response from a queued non-idempotent mutation is marked for review, not automatically retried. The server API still lacks atomic compare-and-swap/idempotency, so this preview must not be treated as a fully transactional roster database.
- A valid online session is required for initial offline caching. Authentication-disabled and guest-only servers can still be used online but are not supported for offline writes. Account changes never replay another account's queued operations.
- Unsupported writes (calendar administration, note/preset management, account settings, etc.) are online only. Offline stats and other cached read-only data may be stale. Routes, lazy-loaded components and data not previously cached may fail to open offline.
- Automatic replay is supported when the app is running/resumed. New WebView outbox replay is not guaranteed with the app fully closed or force-stopped. The previous Android native background job is retained only to drain pre-existing native pending changes. Its native calendar is available solely for legacy migration if necessary.
- The application shell can be recovered after an offline restart when cached resources are available. End-to-end Android device rendering and actual-server synchronization must still be tested.
- The cache and outbox reside in app-private device storage; they are not additionally encrypted at rest. Never clear app data or uninstall with pending changes. A first transition from the old debug certificate to a permanent release certificate may require uninstalling after syncing.

## Scan a duty roster

Open the scanner in the dashboard header. Enter your name as printed on the roster and separate alternative spellings with commas. Select the month, year, destination calendar and image. ML Kit reads the image on the device. Review each suggested duty, fill in missing times and confirm the import. Earlier end times indicate overnight shifts. Offline changes sync when the app reconnects.

## Updates and builds

In-app update prompts continue to check official signed GitHub Release assets. For a production-signed update, supply the same four signing secrets documented in [SIGNING.md](SIGNING.md). Do not change the permanent signing certificate between releases.

```bash
npm ci --ignore-scripts
node scripts/build-android-roster.mjs
node --check android/src/main/assets/bettershift-offline.js
node --test android/tests/*.test.mjs
gradle :android:assembleDebug
```

CI checks the JavaScript transport and simulates offline reload, shift creation/editing, signup, withdrawal, account isolation, and stale-edit conflicts. It also builds an Android APK and exercises release signing with a disposable CI key on pull requests. Real device and Docker-server testing are separate from these mocked tests.
