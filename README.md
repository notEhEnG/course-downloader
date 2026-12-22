<h1 align="center">Course Downloader for Moodle</h1>

<p align="center">Check Moodle deadlines, save course files in one ZIP and download supported Kolektif attachments.</p>

<p align="center">
  <a href="https://github.com/notEhEnG/course-downloader/releases/download/v1.13.0/course-downloader-1.13.0.zip"><strong>⬇️ Download v1.13.0</strong></a>
  &nbsp; · &nbsp; <a href="#features">Features</a>
  &nbsp; · &nbsp; <a href="#install">Install</a>
  &nbsp; · &nbsp; <a href="LEARNWORLDS.md">LearnWorlds</a>
  &nbsp; · &nbsp; <a href="#university-support">Universities</a>
  &nbsp; · &nbsp; <a href="CHANGELOG.md">What’s new</a>
</p>

## Features

<picture>
  <source media="(max-width: 720px)" srcset="docs/images/features-compact.svg">
  <img src="docs/images/features.svg" width="100%" alt="Download courses in one ZIP, preview PDFs, save MP4 lectures, rename files, skip saved files and keep up to 180 days of local history.">
</picture>

<p align="center">
  <img src="docs/images/course.png" width="31%" alt="PDFs selected by default on a sample course">
  <img src="docs/images/viewer.png" width="31%" alt="Reading a PDF and choosing whether to download it">
  <img src="docs/images/assignments.png" width="31%" alt="UTM My courses with deadlines, the cached check time and the Preload courses switch">
</p>

<details>
<summary>Watch the short demo</summary>

![Selecting course files and starting a download](docs/images/demo.gif)

</details>

### Assignments and course files

Open **My courses** to see deadlines. A loading ring appears while you wait, and a progress bar shows how many courses have been checked. Assignments appear as each course loads, and the two totals appear when the scan finishes. Select a course code to filter the list. [Course dots](docs/images/course-priorities.png) mark work due within 48 hours in blue and overdue work in red. Hover over the course code for the status.

The extension recognizes English and Bahasa Melayu assignment dates and submission labels. The popup itself is in English.

Choose [**Course files**](docs/images/my-courses.png) during a scan to open the list as soon as it’s ready. Filter assignments by course first to expand that course’s matching files. **Alt+1** opens Assignments and **Alt+2** opens Course files.

- **Due soon** puts confirmed pending work due within 48 hours first. **Upcoming** moves above **Past due** when every overdue item is more than 14 days old.
- **Submitted** stays collapsed. **Check in Moodle** means the extension couldn’t confirm your submission. Open the assignment to confirm any extension or unclear date.
- **Refresh** checks Moodle again after you submit work. Times use your device’s time zone. There are no desktop alerts.

**Preload courses** is on by default for UTM and every Moodle portal you allow, including sites you enabled before v1.13.0. Your previous UTM setting stays the same. On a visible **My courses** page, the extension can start checking courses and assignment lists once the course cards settle, before you click the extension. Your portal may log these visits.

Turn preloading off for the current site at the bottom of **Assignments** or under **Edit → Preload courses on this site**. Switching tabs won’t repeat a scan. Reload an already open Moodle tab after updating the extension or granting access.

**Partial results?** Expand the notice to see which courses failed and why. **Retry** reuses available results while they’re fresh and checks missing courses or assignment lists. **Oldest check** shows the time of the earliest reused results. **Refresh** starts a full scan.

**Cached** shows when Moodle was last checked. Turning off preloading still lets you reuse manual scans. Enabled Moodle sites can reuse dashboard results and course assignment lists in the same tab for up to five minutes. After submitting work, click **Refresh** to check immediately.

Preloading skips private windows, data saver and pages with more than 12 courses. You can still scan those pages manually. [Privacy details](PRIVACY.md)

## Install

[**Download the ZIP**](https://github.com/notEhEnG/course-downloader/releases/download/v1.13.0/course-downloader-1.13.0.zip) and extract it to a folder you’ll keep. On Windows, right-click the ZIP and choose **Extract All**.

**Already installed?** Finish any downloads, copy the extracted files into your existing extension folder, then click **Reload** on the extension card in your browser’s extension manager. Refresh any open **My courses** tab once.

In **Chrome**, paste `chrome://extensions` into the address bar and press **Enter**.

1. Turn on **Developer mode** at the top right.
2. Click **Load unpacked** at the top left.

<p>
  <img src="docs/images/chrome-developer-mode.png" width="380" alt="Step 1. Turn on the Developer mode switch in Chrome.">
  <img src="docs/images/chrome-load-unpacked.png" width="380" alt="Step 2. Click Load unpacked on Chrome’s Extensions page.">
</p>

3. Choose the extracted **course-downloader** folder for your version and click **Select Folder**. Keep the folder in place.
4. Click the **puzzle piece** in Chrome’s toolbar, then the **pin** next to **Course Downloader for Moodle**.

<p>
  <img src="docs/images/chrome-select-folder.png" width="380" alt="Step 3. Select the extracted course-downloader folder for your version, then click Select Folder.">
  <img src="docs/images/chrome-pin-extension.png" width="380" alt="Step 4. Open Chrome’s puzzle-piece menu and click the pin to the right of Course Downloader.">
</p>

**Unsure which folder?** Check for `manifest.json` in File Explorer. Chrome’s folder picker may hide files.

<details>
<summary><strong>Using Edge, Brave, Opera or Vivaldi?</strong></summary>

Open your browser’s extensions page, then follow the same steps. In Edge, look for **Developer mode** in the left sidebar.

| Browser | Address or menu |
| --- | --- |
| Microsoft Edge | `edge://extensions` |
| Brave | `brave://extensions` |
| Opera / Opera GX | `opera://extensions` |
| Vivaldi | **Menu → Tools → Extensions** |

</details>

v1.13.0 was tested in Chrome on Windows with fictional courses. Edge was checked on earlier versions. Other browsers listed above are unverified. Firefox, Safari and mobile are unsupported.

## LearnWorlds on Kolektif

**Experimental** · Sign in on [Kolektif](https://kolektif.org/), open a lesson and expand the paperclip menu. Choose **Kolektif** in the extension. The extension prepares a list of possible controls locally on supported lesson pages. It checks visibility when you open the popup. Only visible, supported file links are listed. Use **Show in lesson** for site-only controls.

[Setup, screenshots, sources and test limits](LEARNWORLDS.md) · Signed-in student downloads remain unverified.

## 📚 Download Moodle course files

1. Sign in to your university’s Moodle site. Open a course or **My courses**.
2. Click the extension. If it doesn't detect your portal, [search by university, initials or domain](docs/images/portal-picker.png). Verify the address before clicking **Allow site**.
3. On **My courses**, choose **Course files**. The file filter starts on **PDFs**. Use the file type menu to choose **All files**, **MP4** or another format. If you see **PDFs (0)**, click **Show all files**.
4. Click **Edit** to adjust the [folder settings](docs/images/folder.png). One file downloads directly. Multiple files go into one ZIP by default. Each course has one folder, with no week or chapter subfolders. Turn off **Save multiple files as one ZIP** for separate downloads.

> Only checked files matching your filters will download. You can close the popup while the browser stays open.

### Moodle folders and Books

- **My courses** counts linked Moodle folders without opening them. Open a course or section and choose [**Scan folders**](docs/images/scan-folders.png) to include their files. Folders already shown inline are skipped.
- If the current file type hides every new file, the filter switches to the new format or **All files** for mixed formats. Review the selection before downloading.
- For a Moodle Book, open the chapter you want, then click the extension. It checks only that chapter for linked or embedded files.

### Choosing and saving files

**Shift-click** a second checkbox to select or clear a range of visible files. Press **/** or **Ctrl+F** to search and **Esc** to clear the query. Combine words in any order, such as `week 3 ppt` under **All files**. On **My courses**, you can also include the course code or folder name.

**New & updated** counts changes within the current filter. In **My courses → Course files**, select **All files** to see the formats in each collapsed course.

- **Preview** a PDF with the eye button. Toggle **Include in download** inside the popup. Use **Page Up / Page Down** for pages, **Home / End** for the first or last page, and **[ / ]** to switch PDFs. **← / →** pan wide pages or turn pages when they fit. Use **+ / −** to zoom and **0** to fit the width. Expand to read beside your course. If the side panel is unavailable, the viewer opens in a tab. For password-protected files or PDFs over 32 MiB, use **Open original**.
- **Edit → File names** keeps the original by default. Choose **Activity title** or try **Smart rename** for names like `ABC1234 - Week 03 - Circuit analysis.pdf`. Check the example before saving.
- [**History**](docs/images/history.png) defaults to **180 days** on this device. Previously chosen retention periods and explicit Off settings are preserved. Choose **Off** on shared computers. Search up to 1,000 results by course, file or ZIP name.
- **Newly added** means first seen in retained history. The first scan can mark everything new. **Updated** means Moodle’s published revision or modification details changed. A replacement at the same link with no visible change can go undetected. Check the file individually to download it again.
- **Skip previously saved files** is on by default. If you delete a ZIP or file, reopen the popup or rescan. Once the browser reports it missing, its files are selected again unless another saved copy is available. This can take a few seconds. The extension can’t check extracted copies or changes inside a ZIP.
- **MP4 recordings** can be large. If Moodle doesn’t label a recording, click **Other ?** or **Video ?** to check its type. Reopening the popup in the same Moodle tab remembers the result until you leave or reload the page. Protected streams and external video players are unsupported.
- **Recovery** checks active downloads and ZIPs if the worker sleeps. [Review permissions](PRIVACY.md#why-the-browser-asks-for-permissions).
- **Progress** shows the current file’s title when you hover over the download status in the same course. The percentage counts each file equally and includes the current file’s fraction when its size is known. For unknown sizes, the count advances as files finish.

## University support

UTM is enabled by default. Other portals require permission. **Simulations use sample files.** Community reports are listed separately from independent tests.

| University · Portal | Simulation | Live check |
| --- | --- | --- |
| UTM · [eLearning](https://elearning.utm.my/) | Folder + batch | Dashboard scan · PDF saved on v1.2.0 |
| Queen Mary · [QMplus](https://qmplus.qmul.ac.uk/course/view.php?id=3037) | Folder | Guest PDF saved |
| Guildhall · [Moodle](https://moodle.gsmd.ac.uk/course/view.php?id=429) | Folder | Guest scan only |
| MMU · [eBwise](https://ebwise.mmu.edu.my/) | Folder + batch | Working downloads reported by an MMU user |
| UM · [SPeCTRUM](https://spectrum.um.edu.my/) | Folder | Moodle homepage verified |
| MAHSA / UKM · [Kolektif](https://kolektif.org/) | LearnWorlds attachments, PDF preview + ZIP | Public pages only · experimental |
| MAHSA · [e-Learning](https://newelearn.mahsa.edu.my/moodle/) | Folder + PDF link | Public PDF header verified · signed-in courses untested |
| USM · [eLearn](https://elearning.usm.my/sidang2627/) | Folder | Homepage only |
| UPM · [PutraBLAST](https://learninghub.upm.edu.my/hub2/PutraBLAST.html) | Folder | Public pages on `learninghub.upm.edu.my` only |
| UKM · [UKMFolio](https://ukmfoliov2.ukm.my/) | Folder | Homepage only |
| Monash · [Moodle](https://learning.monash.edu/) | Folder | Sign-in page only |
| Mount Orange · [Demo](https://school.moodledemo.net/) | Folder | Homepage only |

**Awaiting verification** · [Manipal University College Malaysia (MUCM)](https://manipal.edu.my/) appears in search. Its Moodle address is unconfirmed, so downloads and site access are disabled.

[Full test results](COMPATIBILITY.md) · [Request a portal](https://github.com/notEhEnG/course-downloader/issues/new?template=portal_request.yml)

## Troubleshooting

<details>
<summary><strong>Chrome still shows “Temporary ZIP cleanup” after an update</strong></summary>

Chrome can keep an old error while showing the new code. After upgrading from v1.5.1 to v1.5.2, `background/archive.js:19` points to the old report. A new cleanup error in v1.5.2 through v1.13.0 points to line 26.

1. Open `chrome://extensions` → **Course Downloader** → **Errors**. Click the trash icon beside **Temporary ZIP cleanup NoModificationAllowedError**. This clears only that report.
2. Download two small files as one ZIP. Wait for the download to finish, then open the ZIP and check both files.
3. If the error returns, finish any active downloads and click **Reload** on the extension card to retry cleanup. If it keeps happening, [report the bug](https://github.com/notEhEnG/course-downloader/issues/new?template=bug_report.yml) with the browser and extension versions and the new line number. Leave out course details and private links.

</details>

<details>
<summary><strong>Install, update or fix a scan</strong></summary>

- **Missing manifest?** Extract the ZIP and select the inner folder containing `manifest.json`.
- **Still seeing the old popup?** Check for version 1.13.0 in your extension manager and follow the [update steps](#install). Refresh the Moodle tab afterward.
- **Missing files?** Choose **All files** and clear the search. Check site access, use **Scan folders** on the course page or open a separately loaded section.
- **Download failed?** Sign in again, refresh the course and choose **Retry failed**.
- **Removing the extension?** Choose **Remove** in the extension manager. Your downloaded files stay on your device.

</details>

[Get help](SUPPORT.md) · [Report a bug](https://github.com/notEhEnG/course-downloader/issues/new?template=bug_report.yml) · [Report a security concern](SECURITY.md)

## 🔒 Privacy and responsible use

> **Sign in on your university’s site.** The extension uses your existing session. It does not ask for your password or send your password, matric number, student ID, cookies or course list to the developer. The university and its file services can log requests. [See what the extension reads and stores](PRIVACY.md).

**Please respect your university’s terms of use, acceptable use policy, academic integrity rules and course instructions.** Use your own account or an explicitly public guest course. Only save materials you are authorized to download. If your institution restricts automated or bulk downloads, follow those restrictions. Never bypass access controls.

**Copyright and privacy.** Lecture slides, recordings, assessments and other materials may be protected by copyright or confidentiality rules. Rights remain with their respective holders. Access to a course does not itself grant permission to share, upload, sell or redistribute its contents. Respect applicable licences and [copyright rules](https://www.wipo.int/en/web/copyright/faq-copyright). Keep personal information and restricted files private, especially on shared devices.

**Independent project.** This extension is not affiliated with or endorsed by Moodle, LearnWorlds, Kolektif or any listed institution. Names and trademarks belong to their respective owners. The software is provided as is, without a guarantee of compatibility, completeness or continued availability. You are responsible for how you use it and for checking your saved files.

[Community guidelines](CODE_OF_CONDUCT.md) · [Third-party notices](THIRD_PARTY_NOTICES.md) · [Releases](https://github.com/notEhEnG/course-downloader/releases)
