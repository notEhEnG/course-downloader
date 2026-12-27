# Course Downloader for Moodle changelog

## [v1.15.2](https://github.com/notEhEnG/course-downloader/releases/tag/v1.15.2) — 27 Dec 2026

- Added [LectureDock on the Chrome Web Store](https://chromewebstore.google.com/detail/bnlbhhiojkacgildpapbpnonfgmfmghj) as the recommended way to install in Chrome. The [installation guide](README.md#install) also covers manual ZIP installs and updates.
- The GitHub ZIP still appears as **Course Downloader for Moodle**. Only its version number changed. Features, permissions and data handling are unchanged.

## [v1.15.1](https://github.com/notEhEnG/course-downloader/releases/tag/v1.15.1) — 24 Dec 2026

- Separated private download jobs, cookies and expanded PDF previews from the regular session. Embedded previews stay in popup memory. No new permissions.
- Added a retry countdown when Moodle is busy. Leaving a page cancels pending folder reads and waits.
- Kept simultaneous file-type checks disabled across list updates. Reduced repeated row updates and limited history checks to small batches while visible.
- Improved ZIP checksum throughput, consolidated shared filename rules and streamlined long lists.
- UUM opens the current session through its root address. Site access hints now reflect the selected portal and grant.

## [v1.15.0](https://github.com/notEhEnG/course-downloader/releases/tag/v1.15.0) — 24 Dec 2026

- Added 23 optional Moodle hosts across 14 Malaysian universities. Search by university, programme or exact hostname. UTM remains the only default.
- Fixed PDF detection on UM SPeCTRUM and other Moodle sites that encode the file icon in a query parameter. Detection reads the icon locally without opening the file.
- UM now has a successful user-reported PDF download in the compatibility table.
- A 503 stops automatic preloading. A manual dashboard scan slows down after one plain 503 and stops after a second. Rate limits and server wait instructions pause the queue immediately. The page remembers the cooldown for at least one minute, including across popup reopens.

## [v1.14.3](https://github.com/notEhEnG/course-downloader/releases/tag/v1.14.3) — 23 Dec 2026

- **Submitted** labels and checkmarks now appear in green in My courses and individual course assignment lists. Course codes stay cyan and overdue warnings stay red.
- This visual update leaves submission checks, downloads, storage and permissions unchanged.

## [v1.14.2](https://github.com/notEhEnG/course-downloader/releases/tag/v1.14.2) — 23 Dec 2026

- Download settings puts ZIP, skip and preload switches first. The preview separates the download folder from the contents of a ZIP and stacks the details in narrow popups.
- My courses and individual courses show the same assignment cards. Submitted work has a checkmark, pending work has an open circle and unconfirmed work says **Check in Moodle**.
- No changes to permissions, storage, portal requests or download locations.

## [v1.14.1](https://github.com/notEhEnG/course-downloader/releases/tag/v1.14.1) — 23 Dec 2026

- My courses shows titles and deadlines as soon as a course opens. **Checking** stays separate from confirmed submission counts and overdue alerts.
- Scans start with two requests at a time. A visible popup can use a third on responsive sites. Submission checks and recovery requests get up to ten seconds.
- A visible, user-initiated scan can retry one timed-out course once if another course responded successfully. Automatic preloading alone does not retry.
- The tab remembers which Moodle assignment lists work so it can skip redundant requests. No new permissions or persistent data.
- Removed the curved selection stripe from course file groups. Checkboxes and counts still show selection.

## [v1.14.0](https://github.com/notEhEnG/course-downloader/releases/tag/v1.14.0) — 23 Dec 2026

- Course files now highlight revised items, show file types and mark selected course groups. Clear a search without changing the file filter.
- Assignment filters fade at scrollable edges. A wrapping warning keeps Retry accessible, and status badges distinguish draft work and past deadlines.
- Download progress shows the active file. Settings group related options with a folder and filename preview.
- History adds a capacity indicator, an inline search reset and aligned status labels.
- PDF preview shows the rendered zoom percentage, a Fit control and a clearer selection state.
- No new permissions, storage keys or supported sites.

## [v1.13.2](https://github.com/notEhEnG/course-downloader/releases/tag/v1.13.2) — 22 Dec 2026

- Single-course ZIPs now land in the course folder immediately. Later individual files use the same course folder even if the ZIP is still unopened.
- PDFs and presentations go into **LECTURE NOTES** and recordings into **VIDEOS**. Extract **LECTURE NOTES.zip** or **VIDEOS.zip** into its matching folder without an extra nested folder.
- Mixed files from one course go into **Course files.zip**. **My courses.zip** keeps a folder per course.
- Existing downloads stay in place. No new permissions or sites.

## [v1.13.1](https://github.com/notEhEnG/course-downloader/releases/tag/v1.13.1) — 22 Dec 2026

- Course downloads use **Slides**, **Videos**, **Documents**, **Spreadsheets** and **Archives** as needed. Video-only downloads save directly by default, with a separate ZIP switch. Multi-course ZIPs group files by course first.
- A video link that times out while opening gets one retry after a site access check. Empty or incomplete ZIP entries are rejected when detected.
- Course assignment cards now match My courses. When Moodle supplies a deadline without a confirmed submission status, a neutral countdown appears under **Check in Moodle**.
- Incomplete assignment lists can fall back to the other Moodle overview without replacing a known submission status.
- No new permissions or supported sites.

## [v1.13.0](https://github.com/notEhEnG/course-downloader/releases/tag/v1.13.0) — 22 Dec 2026

- **Preload courses** now defaults to on for each Moodle portal you allow, including previously granted sites. Your UTM setting is preserved. Each site may log automatic visits. Switch this off per site in **Assignments** or **Edit**.
- My courses starts checking after the visible course cards settle, even while other page assets load. Opening the popup joins the scan and shows available assignments immediately.
- Granted Kolektif lessons can prepare attachment controls locally without opening menus or fetching files.
- No new permissions or hostnames. Private windows skip preparation and preloading.

## [v1.12.0](https://github.com/notEhEnG/course-downloader/releases/tag/v1.12.0) — 22 Dec 2026

- **My courses** explains incomplete scans. **Retry** keeps your selections and rechecks missing courses or assignment lists while earlier results are fresh. **Refresh** checks everything again.
- Manual UTM scans can reuse results for up to five minutes in the same tab even with **Preload courses** off. **Oldest check** shows when the earliest reused results were checked.
- Search across file names, sections and formats in any word order. On **My courses**, include a course code or folder name. An individual course’s title no longer makes every file match.
- Collapsed courses load their file rows when opened. Large history checks, page scans and download progress updates do less work.
- No new permissions or automatic requests on optional portals.

## [v1.11.0](https://github.com/notEhEnG/course-downloader/releases/tag/v1.11.0) — 22 Dec 2026

- Recognizes Bahasa Melayu assignment dates and submission statuses alongside English. Course filters show due-soon and overdue indicators.
- My courses counts linked folders without opening them. Scans skip inline folders and reveal newly found formats, including on section pages.
- Reopening the popup remembers manually checked file types in the current Moodle tab. Joining a live scan no longer labels it as cached.
- Large file searches wait for a 60 ms typing pause. Short popups keep the file-type buttons accessible. Hover over the active download status for the file title.
- No new permissions or automatic requests on optional portals.

## [v1.10.0](https://github.com/notEhEnG/course-downloader/releases/tag/v1.10.0) — 22 Dec 2026

- **Scan folders** adds files from linked Moodle folders on request. The open Moodle Book chapter can also show embedded PDFs and videos.
- UTM preloading runs at most once per page load. Enabled Moodle portals can reuse manual dashboard and assignment checks for up to five minutes in the same tab. **Refresh** checks again immediately.
- Assignment checks start earlier. If the assignment index is empty, the scanner tries the activities overview and remembers the working endpoint for the scan.
- Fixed dashboard detection on unrelated pages, the blank transition to files and the empty state for assignment-only courses.
- Filter by course before switching to files to expand the matching group. Use **Alt+1** and **Alt+2** to switch views. Large file searches combine quick keystrokes, and the viewer prepares the next PDF page locally.
- No new site permissions.

## [v1.9.2](https://github.com/notEhEnG/course-downloader/releases/tag/v1.9.2) — 22 Dec 2026

- UTM **My courses** can reuse a completed scan in the same tab for up to five minutes. **Cached** shows the original check time. Select **Refresh** for the latest submission status.
- A missing submission row on a readable assignment list shortens reuse to 30 seconds. Failed requests are retried on the next scan.
- A loading ring appears while waiting for assignments or files. Cached results skip the loading screen, and the ring respects reduced motion.
- No new permissions or site access.

## [v1.9.1](https://github.com/notEhEnG/course-downloader/releases/tag/v1.9.1) — 21 Dec 2026

- **My courses** now shows one progress bar while checking courses. The two buttons keep their labels in place and show counts only when the scan finishes.
- You can choose **Course files** while a scan runs. The list opens automatically when ready. Switch back to **Assignments** at any time without restarting the scan.
- No changes to site access, preloading or permissions.

## [v1.9.0](https://github.com/notEhEnG/course-downloader/releases/tag/v1.9.0) — 21 Dec 2026

- **My courses** shows assignments as each course finishes. Opening **Course files** builds the file list and checks download history on demand.
- **Preload courses** is on by default for UTM My courses. A new content script checks course pages and assignment lists while the tab is visible and the browser is idle. UTM may record those visits. Turn it off at the bottom of **Assignments**.
- Reopening the popup can reuse a completed scan in the same tab for up to one minute. **Refresh** bypasses it. A changed course list starts a new scan.
- Automatic checks skip private windows, data saver and pages with more than 12 courses. No new permissions or sites were added.

## [v1.8.0](https://github.com/notEhEnG/course-downloader/releases/tag/v1.8.0) — 21 Dec 2026

- **My courses** opens to **Assignments**. Filter by course code, see submission status and time left, and open an assignment in Moodle. Switch to **Course files** for downloads. Individual courses still open to files.
- Work due within 48 hours comes first. If every past deadline is over 14 days old, upcoming work appears above it. Submitted work stays collapsed, and unconfirmed submissions have a separate group.
- Checking assignments alone leaves **Newly added** file indicators intact. Course filters stay in the popup and make no extra requests.
- History defaults to **180 days** when no duration is saved. Existing choices, including **Off**, are preserved. No new permissions or site access.

## [v1.7.1](https://github.com/notEhEnG/course-downloader/releases/tag/v1.7.1) — 21 Dec 2026

- PDF previews reuse the first validated response. My courses checks up to four courses at once and skips the wait on empty dashboards. ZIP batches can start up to three document requests together while preserving file order.
- Added Shift-click range selection, a count for **New & updated**, search and PDF navigation shortcuts, and byte progress. Shift-clicking a title no longer selects the text. Download, history and preview sizes use decimal KB and MB.
- Kept pages visible during PDF rendering and protected zoom positioning when the previous canvas has no size.
- Preserved usable assignment dates when overview dates are missing. Expanded date format support and kept dates without a time out of countdowns.
- Improved ZIP recovery, cancellation, retries and missing-file detection. Rejected separate downloads are cleaned up when possible.
- Custom folder preferences use hashed course identifiers and stay in memory in private windows. No new permissions.

## [v1.7.0](https://github.com/notEhEnG/course-downloader/releases/tag/v1.7.0) — 21 Dec 2026

- Added quiet Moodle assignment reminders. Open the popup on a course or **My courses** to see pending assignments due within 48 hours. Drafts and reopened attempts count. Submitted work stays quiet even when it hasn’t been graded.
- The popup shows counts for past deadlines and a countdown alongside the exact due date for work due soon.
- Open an individual assignment and rescan to check its current status and any extension. Unclear statuses stay out of the reminder count. No new permissions, background polling or saved submission history.
- Direct requests to external file hosts omit credentials. ZIP creation accepts requests only from the extension’s service worker.
- Restored **Show in lesson** after declining Kolektif file access and respected reduced motion. Added automatic release ZIP and version checks to CI.

## [v1.6.0](https://github.com/notEhEnG/course-downloader/releases/tag/v1.6.0) — 21 Dec 2026

- Added experimental [LearnWorlds support on Kolektif](LEARNWORLDS.md). Search for MAHSA or UKM and select the correct platform. Open the paperclip menu to see attachments. The extension can highlight site-only controls.
- The optional **kolektif.org** permission is separate from **lwfiles.mycourse.app**. Shared-host access is requested only for matching attachments. No new default access.
- Kept PDFs as the default, including when clearing an unsuccessful search. Improved the reload action, file counts and visibility of settings and history controls in small windows.
- Tested with signed-out pages and fictional lessons. Enrolled Kolektif downloads remain unverified.

## [v1.5.4](https://github.com/notEhEnG/course-downloader/releases/tag/v1.5.4) — 21 Dec 2026

- Added **MAHSA University** as an optional Moodle portal on `newelearn.mahsa.edu.my`. UTM remains the only site enabled by default.
- Verified the public **UM SPeCTRUM** homepage and added the English name **University of Malaya** to search.
- **Manipal University College Malaysia (MUCM)** appears as **Awaiting verification**. Its entry cannot request access or start downloads.

## [v1.5.3](https://github.com/notEhEnG/course-downloader/releases/tag/v1.5.3) — 21 Dec 2026

- The popup opens on **PDFs** for individual courses and **My courses**. Rescanning also resets the filter to PDFs.
- Pages with no detected PDFs show **PDFs (0)** and a **Show all files** button. Choose another format to include videos or other files.
- **New & updated** narrows the current list to changes. The dashboard shows format counts under **All files**. Download history now searches courses, filenames and ZIPs.
- The PDF preview supports selecting files, jumping to a page, navigating with arrow keys and zooming with the keyboard. Settings and history close with a click outside or the close button.
- The **alarms** permission lets the browser wake an interrupted separate-file batch. There are no new site permissions.
- File and folder names strip misleading direction controls. The worker validates message senders and download destinations. Resource requests omit the referrer.
- Removed the Preview label. GitHub Actions runs offline tests on pushes and pull requests.

## [v1.5.2](https://github.com/notEhEnG/course-downloader/releases/tag/v1.5.2) — 21 Dec 2026

- Fixed a temporary ZIP cleanup error when Chrome briefly kept the staging file locked. Cleanup now retries before the next batch can start.
- Browser startup and extension updates check for leftover temporary ZIPs. Saved downloads and history stay in place. No new permissions.

## [v1.5.1](https://github.com/notEhEnG/course-downloader/releases/tag/v1.5.1) — 21 Dec 2026

- ZIPs and separate downloads now keep one folder per course. Weekly and chapter headings stay in the picker. Duplicate filenames get a number so both copies survive.
- When the browser reports a ZIP or file missing, the popup clears stale saved labels and selects the affected resources again unless another verified copy exists. History keeps the original result marked **Unavailable**.
- No new permissions. Existing downloads stay where they are.

## [v1.5.0](https://github.com/notEhEnG/course-downloader/releases/tag/v1.5.0) — 21 Dec 2026

- **History now defaults to one semester (180 days).** If you previously chose 7, 30 or 90 days, or explicitly selected **Off**, that setting stays in place. Your browser keeps up to 1,000 download results and 1,000 hashed resource identifiers from scans on this device. Clearing history leaves your files intact.
- **Newly added** means the extension saw the resource for the first time in your retained history. It may have been on Moodle longer. **Updated** appears when Moodle shows a changed revision. If Moodle hides that information, you can still select a saved file to download it again.
- **Unsaved files are selected by default**, including MP4 recordings. With history enabled, **Skip previously saved files** is on by default. The extension checks whether the saved file or ZIP still exists. To check a file’s type with Moodle, click **Other ?** or **Video ?**.
- **Multiple files download as one ZIP by default.** Turn off **Save multiple files as one ZIP** under **Edit** for separate downloads. You can cancel a batch. If some files fail, the ZIP can still contain the successful files. Use **Retry failed** for the rest.
- The new `offscreen` permission lets the browser build the ZIP locally while the popup is closed. The list of permitted sites is unchanged.
- New [issue forms](https://github.com/notEhEnG/course-downloader/issues/new/choose) include privacy checks. The [code of conduct](CODE_OF_CONDUCT.md) and [third-party notices](THIRD_PARTY_NOTICES.md) are available in the repository.

A user reported success on MMU eBwise. Signed-in downloads there have not been independently verified for this version.

## Earlier releases

Dates use Malaysia time (MYT, UTC+8). Each version links to its GitHub release and download.

| Version | Published | What changed |
| --- | --- | --- |
| [v1.4.1](https://github.com/notEhEnG/course-downloader/releases/tag/v1.4.1) | 21 Dec 2026 | Unified the dark theme, added file counts to the type menu and improved keyboard controls and filename previews. Permissions stayed the same. |
| [v1.4.0](https://github.com/notEhEnG/course-downloader/releases/tag/v1.4.0) | 20 Dec 2026 | Added PDF previews and the `sidePanel` permission to read alongside Moodle. Added download progress, smart filenames and optional local history for up to 250 results over 7, 30 or 90 days. History was off by default. |
| [v1.3.0 Preview 3](https://github.com/notEhEnG/course-downloader/releases/tag/v1.3.0-preview.3) | 20 Dec 2026 | Added local search by university name, initials, portal name or domain. No new permissions. |
| [v1.3.0 Preview 2](https://github.com/notEhEnG/course-downloader/releases/tag/v1.3.0-preview.2) | 20 Dec 2026 | Added `activeTab` to detect your portal when you click the toolbar icon. **My courses** now waits for slow-loading course cards. |
| [v1.3.0 Preview 1](https://github.com/notEhEnG/course-downloader/releases/tag/v1.3.0-preview.1) | 20 Dec 2026 | Added nine optional Moodle portals, including MMU eBwise. UTM remained the only site enabled by default. Each additional portal needs your approval. |
| [v1.2.0](https://github.com/notEhEnG/course-downloader/releases/tag/v1.2.0) | 20 Dec 2026 | The first GitHub release, **UTM eLearning PDF Downloader**, saved files from one or several courses into editable folders. Downloads continued after closing the popup. |

Browsers may show **1.2.90**, **1.2.91** and **1.2.92** for the three v1.3.0 previews, respectively.
