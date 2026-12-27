<h1 align="center">LectureDock</h1>
<p align="center">Check Moodle deadlines, preview PDFs and save files from several courses in one ZIP.</p>
<p align="center">
  <a href="https://chromewebstore.google.com/detail/bnlbhhiojkacgildpapbpnonfgmfmghj"><strong>Install from the Chrome Web Store</strong></a><br>
  <a href="https://github.com/notEhEnG/course-downloader/releases/download/v1.15.2/course-downloader-1.15.2.zip">Download v1.15.2 ZIP</a> for manual installation
</p>
<p align="center"><a href="#install">Install</a> · <a href="#features">Features</a> · <a href="#how-to-use">How to use</a> ·
<a href="#universities">Universities</a> · <a href="#privacy-and-responsible-use">Privacy</a> · <a href="CHANGELOG.md">What’s new</a> · <a href="#license">License</a></p>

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

### Quick install for Chrome

1. Open [LectureDock — Course Downloads & Deadlines](https://chromewebstore.google.com/detail/bnlbhhiojkacgildpapbpnonfgmfmghj) in Chrome on your computer.
2. Select **Add to Chrome**, review the permissions and choose **Add extension** if prompted.
3. Open **Extensions** (the puzzle piece) and pin **LectureDock**. Then [open a Moodle course](#how-to-use).

Chrome handles updates automatically. You can skip the ZIP and Developer mode.

### Manual ZIP installation

The GitHub ZIP appears in Chrome as **Course Downloader for Moodle**. Choose one installation method to avoid running two copies.

**[Download the ZIP](https://github.com/notEhEnG/course-downloader/releases/download/v1.15.2/course-downloader-1.15.2.zip) and extract it** to a folder you’ll keep. On Windows, right-click the ZIP and choose **Extract All**. In `chrome://extensions`, enable **Developer mode**, click **Load unpacked** and select the folder containing `manifest.json`.

<details><summary><strong>Load the extracted folder in Chrome (with screenshots)</strong></summary>

<table><tr><td width="50%" valign="top"><strong>1. Enable Developer mode</strong><br>Use the switch at the top right.<br><img src="docs/images/chrome-developer-mode.png" width="380" alt="Developer mode switched on"></td>
<td width="50%" valign="top"><strong>2. Click Load unpacked</strong><br>Look at the top left of the page.<br><img src="docs/images/chrome-load-unpacked.png" width="380" alt="Load unpacked button beside Pack extension"></td></tr>
<tr><td width="50%" valign="top"><strong>3. Select the extracted folder</strong><br>Find <code>manifest.json</code> inside. The folder name varies by version.<br><img src="docs/images/chrome-select-folder.png" width="380" alt="Choose the extracted folder and click Select Folder"></td>
<td width="50%" valign="top"><strong>4. Pin to the toolbar</strong><br>Click the puzzle piece, then the pin beside <strong>Course Downloader for Moodle</strong>.<br><img src="docs/images/chrome-pin-extension.png" width="380" alt="Pin icon beside Course Downloader"></td></tr></table>

</details>
<details><summary><strong>Updating a manual ZIP installation</strong></summary>

Finish active downloads. Copy the extracted files into the existing extension folder, click **Reload** on its card in `chrome://extensions`, then refresh open Moodle tabs.

</details>
<details><summary><strong>Using Edge, Brave, Opera or Vivaldi?</strong></summary>

Open `edge://extensions`, `brave://extensions`, `opera://extensions` or **Vivaldi → Tools → Extensions**. Enable **Developer mode** and choose **Load unpacked** to select the extracted folder. Edge puts **Developer mode** in the left sidebar.

</details>

Tested in Chrome on Windows with fictional courses. Edge was checked on earlier versions. Other listed desktop browsers are unverified. Firefox, Safari and mobile are unsupported.

## How to use

1. **Sign in** on your university’s Moodle site. Open a course or **My courses**.
2. **Click the extension.** UTM is enabled by default. For another site, [find your university](docs/images/portal-picker.png), check the domain and choose **Allow site**.
3. **Check Assignments** for deadlines or switch to [Course files](docs/images/my-courses.png). Filter by course first to open that course’s files.
4. **Pick files and download.** PDFs appear first. Choose **All files** for other formats. A single-course ZIP goes into the course folder immediately. Extract **LECTURE NOTES.zip** there to join any PDFs and presentations saved separately in **LECTURE NOTES**. Recordings go into **VIDEOS** by default. To zip videos instead, select them and turn on **Save videos as one ZIP** in Edit. For separate files, turn off **Save multiple files as one ZIP** in [Edit](docs/images/folder.png).

**Preload courses** is on by default. On **My courses**, checks can start before you click and results can be reused in the same tab for up to five minutes. Turn it off per site in **Assignments** or **Edit**.

- **Checking** shows a deadline while Moodle confirms submission. Only completed checks count toward the progress bar.
- **Retry** checks missing results. **Refresh** checks everything again after you submit work.
- **Missing a folder?** Open the individual course and choose [Scan folders](docs/images/scan-folders.png).
- **Preview a PDF** with the eye button. [Local history](docs/images/history.png) lets you skip saved files. Tick one again to download another copy.

### Assignment deadlines

<p align="center"><img src="docs/images/assignment-deadlines.png" width="48%" alt="Two sample courses with a draft due soon and a worksheet one day overdue">
  <img src="docs/images/assignment-status.png" width="48%" alt="One course showing a draft, an upcoming assignment and a submitted assignment"></p>

[Course dots](docs/images/course-priorities.png) flag deadlines within 48 hours in blue and overdue work in red. **Draft** still needs submission. A countdown under **Check in Moodle** shows the deadline only. Open the assignment to confirm submission.

### Kolektif · LearnWorlds (experimental)

Open a lesson on [Kolektif](https://kolektif.org/) and expand the paperclip menu. Only visible, supported attachments appear. Shared files may need a separate **Allow files** prompt. [Setup and limits](LEARNWORLDS.md)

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

- Preloading runs once per visible My courses page load on enabled Moodle sites. It skips private windows, data saver and lists over 12 courses. **Oldest check** shows the earliest reused result.
- **Server busy** means Moodle asked the scanner to slow down or stop. The countdown shows when you can retry. The extension does not retry automatically when it ends.
- **Edit → File names → Smart rename** adds the course code, section and title. Review the example before saving.
- History defaults to 180 days. On shared devices, choose **History → Off** to clear extension history. Browser downloads and saved files remain.
- **Newly added** means first seen on this profile. **Updated** depends on Moodle’s revision details and can miss replacements.

</details>

## Universities

Search by university, programme or domain. For universities with multiple portals, allow only the site where your courses appear. [Campus links and verification notes](COMPATIBILITY.md#malaysian-portals-added-in-v1150)

**Sample ZIP** uses fictional files. **Live** means a real download. **—** means unverified.

| Portal | Sample ZIP | Live |
| --- | :---: | :---: |
| [UTM eLearning](https://elearning.utm.my/) | ✅ | ✅ |
| [MMU eBwise](https://ebwise.mmu.edu.my/) | ✅ | ✅ User test |
| [UM SPeCTRUM](https://spectrum.um.edu.my/) | ✅ | ✅ User test |
| [MAHSA e-Learning](https://newelearn.mahsa.edu.my/moodle/) | ✅ | — |
| [MAHSA / UKM Kolektif](https://kolektif.org/) | ✅ | — |
| [USM eLearn](https://elearning.usm.my/sidang2627/) | ✅ | — |
| [UPM PutraBLAST](https://learninghub.upm.edu.my/hub2/PutraBLAST.html) | ✅ | — |
| [UKM UKMFolio](https://ukmfoliov2.ukm.my/) | ✅ | — |
| [Monash Moodle](https://learning.monash.edu/) | ✅ | — |
| [APU / APIIT Moodle](https://lms2.apiit.edu.my/) | ✅ | — |
| [IIUM iTa'LeEM](https://italeemc.iium.edu.my/) | ✅ | — |
| [IMU eLearn](https://elearn.imu.edu.my/) | ✅ | — |
| [Nottingham Malaysia Moodle](https://moodle.nottingham.ac.uk/) | ✅ | — |
| [Taylor's myTIMeS](https://mytimes.taylors.edu.my/login/index.php) | ✅ | — |
| [UMPSA KALAM](https://kalam.umpsa.edu.my/) | ✅ | — |
| [UMS iTEL](https://itel.ums.edu.my/) | ✅ | — |
| [UNIMAS eLEAP](https://eleap.unimas.my/) | ✅ | — |
| [UniSZA KeLIP](https://kelip.unisza.edu.my/) | ✅ | — |
| [USIM GOALS](https://goals.usim.edu.my/) | ✅ | — |
| [UTAR WBLE](https://wble.utar.edu.my/) | ✅ | — |
| [UTeM ULearn](https://ulearn.utem.edu.my/hub/) | ✅ | — |
| [UTP ULearn](https://ulearn.utp.edu.my/) | ✅ | — |
| [UUM Online Learning](https://learning.uum.edu.my/) | ✅ | — |
| [Mount Orange demo](https://school.moodledemo.net/) | ✅ | — |
| [Queen Mary QMplus](https://qmplus.qmul.ac.uk/course/view.php?id=3037) | ✅ | ✅ Guest |
| [Guildhall Moodle](https://moodle.gsmd.ac.uk/course/view.php?id=429) | ✅ | — |

[Manipal Malaysia (MUCM)](https://manipal.edu.my/) awaits verification. Access is disabled. [Full results](COMPATIBILITY.md) · [Request a portal](https://github.com/notEhEnG/course-downloader/issues/new?template=portal_request.yml)

## Troubleshooting

<details><summary><strong>Manual ZIP installation failed or Chrome shows an old error</strong></summary>

Check the extracted folder for `manifest.json` in File Explorer. Follow the [manual ZIP steps](#manual-zip-installation). Clear old reports under `chrome://extensions` → **Course Downloader → Errors**, then retry.

</details>
<details><summary><strong>Files missing or a download failed</strong></summary>

Clear search, choose **All files**, and open the relevant section or Book chapter. Check site access and sign in again if needed. Refresh the course, then choose **Retry failed**.

</details>

[Get help](SUPPORT.md) · [Report a bug](https://github.com/notEhEnG/course-downloader/issues/new?template=bug_report.yml) · [Report a security concern](SECURITY.md)

## Privacy and responsible use

> **Disclaimer** · Use your own account or an explicitly public guest course. Follow your institution’s terms, academic integrity policy and course instructions. **Never bypass access controls.** If automated visits are restricted, switch off preloading. If local copies or bulk downloads are prohibited, do not use those features.

**Privacy.** Sign in through your institution. The extension uses your existing session locally. It never asks for your password, matric number or student ID. It sends no credentials, cookies, course lists or files to the developer. Portals and file hosts may log visits, including automatic checks. Keep private links, submissions and student information out of bug reports. [Privacy policy](PRIVACY.md)

**Copyright.** Only download materials you’re authorized to save. Course access does not grant permission to share, upload, sell or redistribute protected content. Keep personal and confidential files private. [Responsible use](SUPPORT.md#disclaimer-and-responsible-use)

**Independent project.** This extension is not affiliated with or endorsed by Moodle, LearnWorlds, Kolektif or any listed institution. Trademarks belong to their owners. The software is provided as is, without guarantees of accuracy, availability or compatibility. Check saved files and confirm deadlines, extensions and submission status in Moodle.

## License

[Noncommercial license](LICENSE) · Free for noncommercial use, including study, teaching and research. **Business use, modification and redistribution require prior written permission** from the copyright holder. Third-party components retain their own licenses.

[Community guidelines](CODE_OF_CONDUCT.md) · [Third-party notices](THIRD_PARTY_NOTICES.md) · [Releases](https://github.com/notEhEnG/course-downloader/releases)
