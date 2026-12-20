# Privacy and permissions

**Course Downloader for Moodle · 1.3 Preview 3 · 20 December 2026**

Portal search runs in the popup. It does not send your search to a server or save it in extension storage. Selecting a result lets you review the domain. Granting site access is a separate action.

**The developer does not receive your password, matric number, student ID, login cookies, course list or downloads through this extension.** There is no developer account, backend, analytics tracker or crash reporting service in this version. You sign in directly with your institution. If the extension ever appears to ask for a password or student ID, stop and check where you installed it from.

## What happens when you use it

1. When you open the popup or rescan, it checks whether the active tab is on an enabled portal. It looks for course headings, section names, resource links and file types. It does not read password values or collect identifiers from sign-in fields.
2. On **My courses**, the extension requests the course pages linked on the current dashboard using your existing browser session. This happens during the scan, before you choose Download. Your university may record course views and file requests under your account.
3. When you download, the extension checks the resource response, follows redirects and looks for the actual file. It checks for sign-in pages so it can report an expired session. The browser handles authentication and saves the selected files. The extension has no permission to read the browser's cookie store.

The extension does not make you anonymous to your university. University sign-in services, your network and browser policies still apply. A name or student number already included in course content, links or filenames may appear locally. Portals can redirect requests to sign-in and storage providers. Those services may receive requests before the extension checks the final address. Keep download links private, including temporary signed links.

## Where information stays

| Location | Contents | How to clear it |
| --- | --- | --- |
| Browser's local extension storage | Folder names and grouping preferences, plus the preference to include other file types | Remove the extension to clear its local settings. |
| Browser's extension session storage | Latest selection, course and file identifiers, resource URLs, names, download IDs, progress and errors | Dismiss a completed batch to clear its status. Restart the browser to clear session data. |
| Your device | Saved files and the browser's download history | Manage these separately. Removing the extension leaves the files in place. |

The extension uses local and session storage. It does not use browser sync storage. Any backup or syncing of your Downloads folder is controlled by your own device settings.

## Why the browser asks for permissions

| Permission | Purpose |
| --- | --- |
| `https://elearning.utm.my/*` | Read UTM course pages and resolve UTM resource links. |
| [`activeTab`](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab) | When you click the toolbar icon, the browser temporarily exposes the active tab to the extension. The popup matches the URL locally against supported HTTPS origins to preselect a portal. It does not scan courses on an optional portal until that portal is enabled. |
| Optional portal origins | Enable only the site you select from the [portal list](COMPATIBILITY.md). The browser permission covers the entire selected host. |
| Optional QMplus storage | QMplus also asks for `qmul-moodle-sitedata.s3.eu-west-2.amazonaws.com` for redirected file responses. The extension does not scan that host or offer it as a separate portal. |
| `scripting` | Run the page scanner when you open the popup or rescan. |
| `downloads` | Start downloads, track completion, cancel a batch and reveal a saved file. This browser permission is broad. The extension checks download IDs against its active batch. |
| `storage` | Keep preferences and let a batch continue when the popup closes. |

You can inspect the [manifest](manifest.json), [site rules](sites.js), [scanner](popup/scanner.js), [popup](popup/popup.js) and [download worker](background/service-worker.js). Chrome documents [optional permissions](https://developer.chrome.com/docs/extensions/reference/api/permissions), [extension storage](https://developer.chrome.com/docs/extensions/reference/api/storage) and [download permissions](https://developer.chrome.com/docs/extensions/reference/api/downloads). To withdraw access, use the extension's site access controls or remove the preview.

## When asking for help

For ordinary problems, see [Support](SUPPORT.md). For a possible exposure of private information, use the [security reporting instructions](SECURITY.md).

GitHub issues are public. A developer or anyone else can see information you choose to post there. Share only your browser version, the steps that failed and a redacted error message. Remove names, email addresses, matric numbers, course lists, file paths and private links from screenshots. Never share passwords, login codes, cookies or session tokens.

Please respect your university’s terms of use, privacy rules and academic integrity policies. Course files may contain confidential information or copyrighted material. Only download files you are authorized to save. Do not share personal information or redistribute protected materials without permission. See the [full disclaimer](SUPPORT.md#disclaimer-and-responsible-use).
