# Privacy and permissions

**Course Downloader for Moodle · 1.15.1 · 24 December 2026**

Searches for portals and download history run locally in the popup. Search terms are never sent to a server or saved in extension storage. Selecting a portal lets you review the domain. Granting site access is a separate action.

**The developer does not receive your password, matric number, student ID, login cookies, course list or downloads through this extension.** There is no developer account, backend, analytics tracker or crash reporting service in this version. You sign in directly with your institution. If the extension ever appears to ask for a password or student ID, stop and check where you installed it from.

## What happens when you use it

1. When you open the popup or rescan, it checks whether the active tab is on an enabled portal. It looks for course headings, section names, resource links and file types. It does not read password values or collect identifiers from sign-in fields.
2. On Moodle **My courses**, the extension reads the course pages linked on the dashboard using your current session. Starting with v1.13.0, **Preload courses** defaults to on for each Moodle portal you allow, including existing grants. Your previous UTM setting stays in effect. A visible My courses page can check linked course pages and assignment lists automatically once per page load, before you open the popup. Your institution may log these visits. Turn it off for the current site in Assignments or download settings, or revoke site access in the browser.
3. When you download or ask to check a file type, the extension requests the resource using your existing session. Checking a type may load a Moodle wrapper page and contact the file host. It stops the transfer after identifying the file. The extension has no permission to read the browser's cookie store.
4. Opening a preview requests that PDF from the portal or its approved file host. Browsing to another PDF or reopening it in a side panel can make another request. [PDF.js](viewer/pdfjs/UPSTREAM.md) renders the file in the browser. The extension does not send it to an online viewer or store PDF bytes in its history. Smart renaming uses the displayed title, section and course locally.

Choosing **Scan folders** requests the linked folder pages in the open Moodle course. Your university may log these visits. Opening a Moodle Book chapter allows the extension to scan the current chapter. It does not follow links to other chapters. The PDF reader can prepare the next page from the PDF bytes it already has.

During a user-initiated dashboard scan, a temporary network or server error can trigger one extra request for that course. If a course times out and another course has responded successfully, the extension can retry one timed-out course once while the tab is visible. Automatic preloading alone does not retry failed pages. **Retry** can reuse successful results in the same tab within their original time limit. A sign-in or rate-limit response stops new requests for that scan.

An HTTP 503 stops preloading immediately. During a visible manual dashboard scan, one 503 without a Retry-After header slows remaining requests to one at a time, at least a second apart. The scanner does not automatically retry the busy course. A second 503, a 429 or a server request to wait stops the queue. The scanner pauses new reads in the same page for at least a minute after an overload, respecting longer Retry-After delays. This deadline lives in memory only. Reopening the popup or clicking Refresh cannot bypass it, and its expiry does not trigger a scan.

Video-only batches save separately by default. The browser saves single-course ZIPs and later individual files in the same course folder under Downloads. The extension does not search for extracted files or modify existing ZIPs.

If a video link times out while opening, a download you started may request the link once more after checking site access. This also applies to videos in a ZIP.

On **Moodle**, scanning a course with assignment links also checks its assignment list or activities overview. If the first list lacks submission information, the extension can check the other list for missing entries. Moodle may log these requests. The extension matches links by activity ID and reads dates and submission states in memory. It only reads an individual assignment page when you open it yourself. It does not save assignment status to download history, run scheduled checks or send desktop notifications. Opening an assignment link can count as a view in Moodle.

Direct extension requests to approved external storage hosts omit credentials and reject redirects. Initial Moodle requests can still follow browser-managed redirects.

On **Kolektif**, an enabled lesson can prepare references to possible attachment controls in tab memory before the popup opens. This makes no network requests. The popup checks the current visibility and destination of each link. It does not open other lessons, click site controls or extract embedded player content. **Show in lesson** scrolls to a control and highlights it. The extension requests file-host access only after a matching attachment appears and you click **Allow files**. Extension fetches to this shared host omit cookies and reject redirects. The browser handles separate downloads and opening original links under its normal cookie and download policies.

Kolektif history uses a hash of the attachment URL including the query string. A different signed URL can appear new. The raw link can be present in temporary batch or preview state and your browser's download records. Keep these private.

The extension does not make you anonymous to your university. University sign-in services, your network and browser policies still apply. A name or student number already included in course content, links or filenames may appear locally. Portals can redirect requests to sign-in and storage providers. Those services may receive requests before the extension checks the final address. Keep download links private, including temporary signed links.

## Where information stays

| Location | Contents | How to clear it |
| --- | --- | --- |
| Moodle tab memory | Enabled Moodle portals can reuse dashboard results or a course assignment list in that tab for up to five minutes. This can include file links, deadlines and submission states. Missing submission rows shorten reuse to 30 seconds. In regular windows, the tab also remembers which assignment list routes work for each Moodle installation until sign-in or page exit. Private windows skip reuse. Preloading skips private windows, data saver and lists over 12 courses. | Refresh to replace the results or leave the page to clear them. Turning off preloading clears the existing My courses snapshot on that site. Manual scans can still finish and reuse results in that tab. |
| Checked file types | In a regular Moodle tab, **Other ?** and **Video ?** can keep up to 500 checked file types in page memory with their course and resource identifiers and revision markers. The extension skips a saved type if the revision changes. | Reload or leave the page to clear these hints. Private windows skip them. |
| Browser's local extension storage | Per-site preload switches, ZIP, naming and skip settings. The switch key identifies the portal hostname when you change an optional site's setting. A custom course folder name is linked to a hash of the course identifier. Default folders need no saved course key. | Choose **Edit → Use default → Save** to forget a custom name. Removing the extension clears local settings. |
| Local history, 180 days by default | Up to 1,000 saved or failed results from this extension with file, archive and course labels, time, download ID and matching hashes. Up to 1,000 additional first-seen or changed link records contain hashes of resource identifiers and available revision markers, timestamps and change flags. No file contents, authentication cookies or full download paths are needed for matching. | In **History**, choose Off, 7, 30, 90 or 180 days. Existing explicit choices are preserved. Entries are pruned on access and browser startup. **Clear history** resets outcomes and first-seen markers. **Off** also stops tracking and resets duplicate skipping. |
| Popup memory | The embedded PDF list, titles, selection and URLs stay in the popup and its preview frame. | Close the preview or the popup. |
| Regular extension session storage | Course and file identifiers, resource URLs, names, download IDs, progress, errors and the expanded viewer's PDF list | Dismiss a completed batch to clear its status. Close the browser window to clear its expanded preview list. Restart the browser to clear session data. |
| Private browsing session | When you allow Incognito, a separate worker uses the private cookie session. Private jobs and expanded preview lists use the private profile's temporary IndexedDB. Private jobs do not update the toolbar badge or extension history. | Finish downloads before closing the last private window. Closing it clears the private session. Files already saved remain on disk. |
| Temporary extension storage | A ZIP is built locally by streaming selected files to a private temporary file. Space is needed for both the archive and the saved copy. | The extension removes the temporary archive after saving, failure or cancellation. If the browser still holds the file open, cleanup retries for up to three seconds. It also checks for leftovers on browser startup and extension updates. |
| Your device | Saved files and the browser's download history | Manage these separately. Removing the extension leaves the files in place. |

Custom folders are preferences and survive clearing history. When you revisit a course in a regular window, older folder keys that included the course address are migrated or removed. Unvisited courses can retain older keys. In private windows, custom folder names last only until the popup closes. A hash can still link repeated visits on the device.

For separate downloads, the extension checks the final file type and address. If the browser reports HTML or an unapproved destination, the extension tries to remove the rejected file and its browser download entry using the active download ID. If removal fails, check Downloads before retrying.

General preferences such as naming and ZIP settings are shared between regular and private windows. It does not use browser sync storage. Any backup or syncing of your Downloads folder is controlled by your own device settings.

Anyone using the same browser profile may see history, even if you change Moodle accounts. Turn history off on shared devices. On **My courses**, newly seen files are recorded when you open **Course files**. On individual courses, file tracking starts when the page is scanned. The extension checks only the browser download IDs associated with its own results. While visible, the popup rechecks files and ZIPs in small batches for the current selection list, last batch and displayed history. It cannot inspect extracted copies. It does not import the browser's full downloads list or browsing history. A resource hash supports matching and is not a guarantee of anonymity. Clearing extension history leaves the browser's downloads list, current session and saved files intact.

## Why the browser asks for permissions

| Permission | Purpose |
| --- | --- |
| `https://elearning.utm.my/*` | Read UTM course pages and resolve UTM resource links. |
| [`activeTab`](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab) | When you click the toolbar icon, the browser temporarily exposes the active tab to the extension. The popup matches the URL locally against supported HTTPS origins to preselect a portal. It does not scan courses on an optional portal until that portal is enabled. |
| Optional portal origins | Enable only the site you select from the [portal list](COMPATIBILITY.md). The browser permission covers the entire selected host. Separate campus or programme hosts require separate grants. A grant does not include a separate university sign-in server. The pending Manipal Malaysia entry has no site permission. |
| Optional LearnWorlds site | `https://kolektif.org/*` is a separate opt-in for Kolektif. Moodle permissions do not include it. |
| Optional LearnWorlds file host | `https://lwfiles.mycourse.app/*` covers a shared host. Code restricts file requests to the observed Kolektif public folder. The host is never scanned as a portal. Revoke this grant separately in browser settings. |
| Optional QMplus storage | QMplus also asks for `qmul-moodle-sitedata.s3.eu-west-2.amazonaws.com` for redirected file responses. The extension does not scan that host or offer it as a separate portal. |
| `scripting` | Read the active page when you open the popup or rescan. Scripts run on UTM My courses and on My courses pages for granted Moodle portals. Enabled Kolektif lesson pages prepare attachment controls locally. Storage hosts have no content scripts. |
| `downloads` | Start downloads, track progress, cancel a batch and reveal a saved file. With history enabled, check individual saved download IDs for existing files. |
| [`sidePanel`](https://developer.chrome.com/docs/extensions/reference/api/sidePanel) | Open the PDF viewer beside your course in supported browsers. |
| `storage` | Keep preferences and let a batch continue when the popup closes. |
| [`alarms`](https://developer.chrome.com/docs/extensions/reference/api/alarms) | Wake a suspended download worker to check an active download or recover an interrupted ZIP. The one-minute alarm is cleared when that batch ends. It does not schedule course scans. |
| [`offscreen`](https://developer.chrome.com/docs/extensions/reference/api/offscreen) | Prepare and save one ZIP in a hidden local document while the popup is closed. |

### Inspect the code

- [Manifest](manifest.json), [site rules](sites.js), [portal picker](popup/portal-picker.js), [Moodle scanner](popup/scanner.js), [assignment reminders](popup/assignments.js) and [LearnWorlds scanner](popup/learnworlds.js)
- [Popup](popup/popup.js), [local history interface](popup/history.js), [history storage and matching](background/history.js) and [filename rules](course.js)
- [Download worker](background/service-worker.js), [resource requests](background/resources.js), [ZIP coordinator](background/archive.js), [offscreen document](background/archive-page.js) and [ZIP writer](background/zip.js)
- [PDF viewer](viewer/viewer.mjs) and [preview data handling](viewer/preview-data.mjs)

Chrome documents [optional permissions](https://developer.chrome.com/docs/extensions/reference/api/permissions), [extension storage](https://developer.chrome.com/docs/extensions/reference/api/storage) and [download permissions](https://developer.chrome.com/docs/extensions/reference/api/downloads). To withdraw access, use the extension’s site access controls or remove the extension.

## When asking for help

For ordinary problems, see [Support](SUPPORT.md). For a possible exposure of private information, use the [security reporting instructions](SECURITY.md).

GitHub issues are public. A developer or anyone else can see information you choose to post there. Share only your browser version, the steps that failed and a redacted error message. Remove names, email addresses, matric numbers, course lists, file paths and private links from screenshots. Never share passwords, login codes, cookies or session tokens.

Please respect your university’s terms of use, privacy rules and academic integrity policies. Course files may contain confidential information or copyrighted material. Only download files you are authorized to save. Do not share personal information or redistribute protected materials without permission. See the [full disclaimer](SUPPORT.md#disclaimer-and-responsible-use).
