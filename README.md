<h1 align="center">Course Downloader for Moodle</h1>
<p align="center">Check deadlines, preview PDFs and save files from several courses in one ZIP.</p>
<p align="center"><a href="https://github.com/notEhEnG/course-downloader/releases/download/v1.13.0/course-downloader-1.13.0.zip"><strong>⬇️ Download v1.13.0</strong></a></p>
<p align="center"><a href="#install">Install</a> · <a href="#features">Features</a> · <a href="#how-to-use">How to use</a> ·
<a href="#universities">Universities</a> · <a href="#privacy-and-responsible-use">Privacy</a> · <a href="CHANGELOG.md">What’s new</a></p>

## Features

<picture><source media="(max-width: 720px)" srcset="docs/images/features-compact.svg">
  <img src="docs/images/features.svg" width="100%" alt="Multi-course ZIP, PDF preview, MP4 downloads, smart renaming, skip saved files and local history"></picture>

<p align="center"><img src="docs/images/course.png" width="31%" alt="Selecting PDFs in a course">
  <img src="docs/images/viewer.png" width="31%" alt="Previewing a lecture PDF">
  <img src="docs/images/assignments.png" width="31%" alt="Checking upcoming and overdue assignments"></p>

- Check deadlines and submission labels in English or Bahasa Melayu. The popup uses English.
- Download PDFs, slides and MP4s together, sorted into course folders.
- Preview PDFs and change your selection while reading.
- Rename files by course and week. Local history helps you skip saved files.
- Run locally with your existing login. No developer server or analytics.

<details><summary><strong>Watch the short demo</strong></summary>

![Selecting course files and starting a download](docs/images/demo.gif)

</details>

## Install

**[Download the ZIP](https://github.com/notEhEnG/course-downloader/releases/download/v1.13.0/course-downloader-1.13.0.zip) and extract it** to a folder you’ll keep. On Windows, right-click the ZIP and choose **Extract All**. Then open `chrome://extensions` in Chrome.

<table><tr><td width="50%" valign="top"><strong>1. Enable Developer mode</strong><br>Turn on the switch at the top right of the Extensions page.<br><img src="docs/images/chrome-developer-mode.png" width="380" alt="Developer mode switched on"></td>
<td width="50%" valign="top"><strong>2. Click Load unpacked</strong><br>Find it at the top left of the Extensions page.<br><img src="docs/images/chrome-load-unpacked.png" width="380" alt="Load unpacked button beside Pack extension"></td></tr>
<tr><td width="50%" valign="top"><strong>3. Select the extracted folder</strong><br>Choose the folder containing <code>manifest.json</code>. Your version number may differ from the example.<br><img src="docs/images/chrome-select-folder.png" width="380" alt="Choose the extracted folder and click Select Folder"></td>
<td width="50%" valign="top"><strong>4. Pin to the toolbar</strong><br>Click Chrome’s puzzle piece, then the pin beside <strong>Course Downloader for Moodle</strong>.<br><img src="docs/images/chrome-pin-extension.png" width="380" alt="Pin icon beside Course Downloader"></td></tr></table>

<details><summary><strong>Updating an existing install</strong></summary>

Finish active downloads. Copy the extracted files into the existing extension folder, click **Reload** on its card in `chrome://extensions`, then refresh open Moodle tabs.

</details>
<details><summary><strong>Using Edge, Brave, Opera or Vivaldi?</strong></summary>

Open `edge://extensions`, `brave://extensions`, `opera://extensions` or **Vivaldi → Tools → Extensions**. Follow the same steps. Edge puts **Developer mode** in the left sidebar.

</details>

Tested in Chrome on Windows with fictional courses. Edge was checked on earlier versions. Other listed desktop browsers are unverified. Firefox, Safari and mobile are unsupported.

## How to use

1. **Sign in** on your university’s Moodle site. Open a course or **My courses**.
2. **Click the extension.** UTM is enabled by default. For another site, [find your university](docs/images/portal-picker.png), check the domain and choose **Allow site**.
3. **Check Assignments** for deadlines or switch to [Course files](docs/images/my-courses.png). Filter by course first to open that course’s files.
4. **Pick files and download.** PDFs appear first. Choose **All files** for other formats. Multiple checked files matching your filters go into one ZIP. For separate files, turn off **Save multiple files as one ZIP** in [Edit](docs/images/folder.png).

**Preload courses** is on by default. On **My courses**, checks can start before you click and results can be reused in the same tab for up to five minutes. Turn it off per site in **Assignments** or **Edit**.

- **Retry** checks missing results. **Refresh** checks everything again after you submit work.
- **Missing a folder?** Open the individual course and choose [Scan folders](docs/images/scan-folders.png).
- **Preview a PDF** with the eye button. [Local history](docs/images/history.png) lets you skip saved files. Tick one again to download another copy.

**[Kolektif](https://kolektif.org/) · LearnWorlds (experimental)**<br>
Expand the paperclip menu in a lesson. Only visible, supported attachments appear. Shared files may need a separate **Allow files** prompt. [Setup and limits](LEARNWORLDS.md)

<details><summary><strong>Keyboard shortcuts and PDF controls</strong></summary>

| Action | Shortcut |
| --- | --- |
| Search or clear search | `/` or `Ctrl+F` · `Esc` to clear |
| Assignments or Course files | `Alt+1` or `Alt+2` |
| Select a range of visible files | Shift-click the second checkbox |
| Change page or jump to either end | `Page Up` / `Page Down` · `Home` / `End` |
| Previous or next PDF | `[` / `]` |
| Zoom in, zoom out or fit width | `+` / `−` / `0` |

For password-protected PDFs or files over 32 MiB, choose **Open original**.

</details>
<details><summary><strong>Deadlines, preloading, file names and history</strong></summary>

- [Course dots](docs/images/course-priorities.png) mark work due within 48 hours in blue and overdue work in red. Confirm extensions and unclear statuses in Moodle.
- Preloading runs once per visible My courses page load on enabled Moodle sites. It skips private windows, data saver and lists over 12 courses. **Oldest check** shows the earliest reused result.
- **Edit → File names → Smart rename** adds the course code, section and title. Review the example before saving.
- History defaults to 180 days. On shared devices, choose **History → Off** to clear extension history. Browser downloads and saved files remain.
- **Newly added** means first seen on this profile. **Updated** depends on Moodle’s revision details and can miss replacements.

</details>

## Universities

Simulations use fictional courses. Live checks and community reports cover only the results shown.

| Portal | Simulation | Live check or report |
| --- | --- | --- |
| [UTM eLearning](https://elearning.utm.my/) | Folder + batch | Dashboard scan · PDF saved on v1.2.0 |
| [MMU eBwise](https://ebwise.mmu.edu.my/) | Folder + batch | Downloads reported by an MMU user |
| [UM SPeCTRUM](https://spectrum.um.edu.my/) | Folder | Moodle homepage verified |
| [MAHSA e-Learning](https://newelearn.mahsa.edu.my/moodle/) | Folder + PDF link | Public PDF headers only |
| [MAHSA / UKM Kolektif](https://kolektif.org/) | Attachments, preview + ZIP | Public pages only |
| [USM eLearn](https://elearning.usm.my/sidang2627/) | Folder | Public homepage |
| [UPM PutraBLAST](https://learninghub.upm.edu.my/hub2/PutraBLAST.html) | Folder | Public pages on this host only |
| [UKM UKMFolio](https://ukmfoliov2.ukm.my/) | Folder | Public homepage |
| [Monash Moodle](https://learning.monash.edu/) | Folder | Sign-in page only |
| [Mount Orange demo](https://school.moodledemo.net/) | Folder | Public homepage |
| [Queen Mary QMplus](https://qmplus.qmul.ac.uk/course/view.php?id=3037) | Folder | One guest PDF saved |
| [Guildhall Moodle](https://moodle.gsmd.ac.uk/course/view.php?id=429) | Folder | Guest scan only |

[Manipal Malaysia (MUCM)](https://manipal.edu.my/) awaits verification. Access is disabled. [Full results](COMPATIBILITY.md) · [Request a portal](https://github.com/notEhEnG/course-downloader/issues/new?template=portal_request.yml)

## Troubleshooting

<details><summary><strong>Installation failed or Chrome shows an old error</strong></summary>

Check the extracted folder for `manifest.json` in File Explorer. Follow the [install steps](#install). Clear old reports under `chrome://extensions` → **Course Downloader → Errors**, then retry.

</details>
<details><summary><strong>Files missing or a download failed</strong></summary>

Clear search, choose **All files**, and open the relevant section or Book chapter. Check site access and sign in again if needed. Refresh the course, then choose **Retry failed**.

</details>

[Get help](SUPPORT.md) · [Report a bug](https://github.com/notEhEnG/course-downloader/issues/new?template=bug_report.yml) · [Report a security concern](SECURITY.md)

## Privacy and responsible use

**Sign in through your institution.** The extension uses your existing session locally. It never asks for passwords or student IDs. It sends no credentials, cookies, course lists or downloads to the developer. Portals and file hosts may log visits. [Privacy details](PRIVACY.md)

Follow course rules, academic integrity policies and copyright law. Only save materials you’re allowed to download. Never bypass access controls or redistribute protected content without permission. [Responsible use](SUPPORT.md#disclaimer-and-responsible-use)

This independent project is unaffiliated with Moodle, LearnWorlds, Kolektif and the listed institutions. The [noncommercial license](LICENSE) prohibits business use.

[Community guidelines](CODE_OF_CONDUCT.md) · [Third-party notices](THIRD_PARTY_NOTICES.md) · [Releases](https://github.com/notEhEnG/course-downloader/releases)
