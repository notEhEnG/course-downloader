<h1 align="center">Course Downloader for Moodle</h1>

<p align="center">Download notes from one course or a whole semester. Keep them organized by course and week.</p>

<p align="center">
  <a href="https://github.com/notEhEnG/course-downloader/archive/refs/heads/main.zip"><strong>⬇️ Download 1.3 Preview 2</strong></a>
  &nbsp; · &nbsp; <a href="#install">Install</a>
  &nbsp; · &nbsp; <a href="#university-support">Universities</a>
  &nbsp; · &nbsp; <a href="https://github.com/notEhEnG/course-downloader/releases">Releases</a>
</p>

<p align="center">
  <img src="docs/images/course.png" width="43%" alt="Individual files and saved PDFs in a sample course">
  &nbsp;
  <img src="docs/images/my-courses.png" width="43%" alt="Selecting files across six sample courses">
</p>

## Install

1. **[Download the ZIP](https://github.com/notEhEnG/course-downloader/archive/refs/heads/main.zip)** and extract it. Keep the folder containing `manifest.json` in Documents.
2. **Open your desktop browser’s extensions page** using the address or menu below.

   | Browser | Address or menu |
   | --- | --- |
   | Chrome / Chromium | `chrome://extensions` |
   | Microsoft Edge | `edge://extensions` |
   | Brave | `brave://extensions` |
   | Opera / Opera GX | `opera://extensions` |
   | Vivaldi | **Menu → Tools → Extensions** |

3. Turn on **Developer mode** and click **Load unpacked**. Select the folder containing `manifest.json`.
4. Pin **Course Downloader for Moodle (Preview)** from the Extensions menu. Leave the folder in place.

Tested on Chrome and Edge for Windows. Other browsers listed above are unverified. Firefox, Safari and mobile are unsupported.

## 📚 Download course files

1. Sign in to your university’s Moodle site. Open a course or **My courses**.
2. Click the extension. It detects your portal. If prompted, verify the domain and click **Allow site**.
3. Select courses or individual files. PDFs start selected. For slides and documents, choose **All files** and tick the extra files.
4. Click **Edit** to adjust the [folder settings](docs/images/folder.png). Check the file count and click **Download**.

> Only checked files matching your filters will download. You can close the popup while the browser stays open.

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
| UPM · [PutraBLAST](https://learninghub.upm.edu.my/blastdip/) | Folder | Homepage only |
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

**Your password, matric number, student ID and cookies are never sent to the developer.** The extension uses your existing session. Your university may log requests. [Privacy details](PRIVACY.md)

Please respect your university’s terms, academic integrity rules and restrictions on bulk downloads. Only save authorized materials. Keep private files confidential and respect copyright. Downloading a file does not grant redistribution rights.

Independent project, unaffiliated with Moodle or any university. [Full disclaimer](SUPPORT.md#disclaimer-and-responsible-use)
