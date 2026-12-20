<h1 align="center">Course Downloader for Moodle</h1>

<p align="center">Download notes from one course or a whole semester. Keep them organized by course and week.</p>

<p align="center">
  <a href="https://github.com/notEhEnG/course-downloader/releases/download/v1.4.1/course-downloader-1.4.1.zip"><strong>⬇️ Download v1.4.1</strong></a>
  &nbsp; · &nbsp; <a href="#install">Install</a>
  &nbsp; · &nbsp; <a href="#university-support">Universities</a>
  &nbsp; · &nbsp; <a href="https://github.com/notEhEnG/course-downloader/releases">Releases</a>
</p>

<p align="center">
  <img src="docs/images/course.png" width="43%" alt="File type menu with counts and the selected PDF filter in a sample course">
  &nbsp;
  <img src="docs/images/my-courses.png" width="43%" alt="Selecting files across six sample courses">
</p>

## Install

[**Download the ZIP**](https://github.com/notEhEnG/course-downloader/releases/download/v1.4.1/course-downloader-1.4.1.zip) and extract it to a folder you’ll keep. On Windows, right-click the ZIP and choose **Extract All**.

In **Chrome**, paste `chrome://extensions` into the address bar and press **Enter**.

1. Turn on **Developer mode** at the top right.
2. Click **Load unpacked** at the top left.

<p>
  <img src="docs/images/chrome-developer-mode.png" width="380" alt="Step 1. Turn on the Developer mode switch in Chrome.">
  <img src="docs/images/chrome-load-unpacked.png" width="380" alt="Step 2. Click Load unpacked on Chrome’s Extensions page.">
</p>

3. Choose the extracted **course-downloader** folder for your version and click **Select Folder**. Keep the folder in place.
4. Click the **puzzle piece** in Chrome’s toolbar, then the **pin** next to **Course Downloader for Moodle (Preview)**.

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

Tested on Chrome and Edge for Windows. Other browsers listed above are unverified. Firefox, Safari and mobile are unsupported.

## 📚 Download course files

1. Sign in to your university’s Moodle site. Open a course or **My courses**.
2. Click the extension. If it doesn't detect your portal, [search by university, initials or domain](docs/images/portal-picker.png). Verify the address before clicking **Allow site**.
3. Select courses or individual files. PDFs start selected. For slides and documents, choose **All files** and tick the extra files.
4. Click **Edit** to adjust the [folder settings](docs/images/folder.png). Check the file count and click **Download**.

> Only checked files matching your filters will download. You can close the popup while the browser stays open.

### Choosing and saving files

The popup and PDF viewer use one dark theme. PDFs keep their original page colors. The file type menu shows a count for each format. Use the arrow keys and **Enter** to choose an option, or **Esc** to close the menu without changing it.

- **Preview** a PDF with the eye button. Browse matching PDFs, change pages or open the viewer beside your course. If the side panel is unavailable, the viewer opens in a tab. For password-protected files or PDFs over 32 MiB, use **Open original**.
- **Edit → File names** keeps the original by default. Choose the Moodle title or try **Smart rename** for names like `ABC1234 - Week 03 - Circuit analysis.pdf`. Check the example before saving.
- **History** is off by default. Choose 7, 30 or 90 days to remember up to 250 results on this device. Use **Edit → Skip previously saved files** to skip matching links when the browser still reports a saved file. Turn skipping off to fetch revisions at the same link.
- **Progress** counts each file equally and includes the current file’s fraction when its size is known. For unknown sizes, the count advances as files finish.

## University support

UTM is enabled by default. Other portals require permission. **Simulations use sample files.** Signed-in downloads outside UTM remain unverified.

| University · Portal | Simulation | Live check |
| --- | --- | --- |
| UTM · [eLearning](https://elearning.utm.my/) | Folder + batch | Dashboard scan · PDF saved on v1.2.0 |
| Queen Mary · [QMplus](https://qmplus.qmul.ac.uk/course/view.php?id=3037) | Folder | Guest PDF saved |
| Guildhall · [Moodle](https://moodle.gsmd.ac.uk/course/view.php?id=429) | Folder | Guest scan only |
| MMU · [eBwise](https://ebwise.mmu.edu.my/) | Folder + batch | Portal detected |
| UM · [SPeCTRUM](https://spectrum.um.edu.my/) | Folder | Homepage only |
| USM · [eLearn](https://elearning.usm.my/sidang2627/) | Folder | Homepage only |
| UPM · [PutraBLAST](https://learninghub.upm.edu.my/hub2/PutraBLAST.html) | Folder | Public pages on `learninghub.upm.edu.my` only |
| UKM · [UKMFolio](https://ukmfoliov2.ukm.my/) | Folder | Homepage only |
| Monash · [Moodle](https://learning.monash.edu/) | Folder | Sign-in page only |
| Mount Orange · [Demo](https://school.moodledemo.net/) | Folder | Homepage only |

[Full test results](COMPATIBILITY.md) · [Request a portal](CONTRIBUTING.md)

## Troubleshooting

<details>
<summary><strong>Install, update or fix a scan</strong></summary>

- **Missing manifest?** Extract the ZIP and select the inner folder containing `manifest.json`.
- **Updating or seeing a startup error?** Finish your downloads, copy the new files into the existing extension folder, then click **Reload** in your browser’s extension manager.
- **Missing files?** Check site access, clear filters and rescan. Open separate Moodle folders or additional course pages individually.
- **Download failed?** Sign in again, refresh the course and choose **Retry failed**.
- **Removing the extension?** Choose **Remove** in the extension manager. Your downloaded files stay on your device.

</details>

[Get help](SUPPORT.md) · [Report a bug](https://github.com/notEhEnG/course-downloader/issues) · [Report a security concern](SECURITY.md)

## 🔒 Privacy and responsible use

> **Sign in on your university’s site.** The extension uses your existing session. It does not ask for your password or send your password, matric number, student ID, cookies or course list to the developer. The university and its file services can log requests. [See what the extension reads and stores](PRIVACY.md).

**Please respect your university’s terms of use, acceptable use policy, academic integrity rules and course instructions.** Use your own account or an explicitly public guest course. Only save materials you are authorized to download. If your institution restricts automated or bulk downloads, follow those restrictions. Never bypass access controls.

**Copyright and privacy.** Lecture slides, recordings, assessments and other materials may be protected by copyright or confidentiality rules. Rights remain with their respective holders. Access to a course does not itself grant permission to share, upload, sell or redistribute its contents. Respect applicable licences and [copyright rules](https://www.wipo.int/en/web/copyright/faq-copyright). Keep personal information and restricted files private, especially on shared devices.

**Independent project.** This extension is not affiliated with or endorsed by Moodle or any listed institution. Names and trademarks belong to their respective owners. The software is provided as is, without a guarantee of compatibility, completeness or continued availability. You are responsible for how you use it and for checking your saved files.
