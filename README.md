# Course Downloader for Moodle · 1.3 Preview 2

Save lecture notes from one course or several at once. Choose the files you want, then let the extension sort them into course folders while you keep browsing.

**[Download current main (.zip)](https://github.com/notEhEnG/course-downloader/archive/refs/heads/main.zip)** · [Install](#install) · [University support](#university-support-and-test-results) · [Privacy](PRIVACY.md) · [Published releases](https://github.com/notEhEnG/course-downloader/releases)

This desktop preview lets you try selected Moodle portals. Check the [test results](#university-support-and-test-results) for your university before trying a batch. You do not need Git or a terminal.

> **Sign in on your university’s site.** The extension uses your existing session. It does not ask for your password or send your password, matric number, student ID, cookies or course list to the developer. The university and its file services can log requests. [See what the extension reads and stores](PRIVACY.md).

## Connect your university’s Moodle portal

1. [Install the preview](#install) in a separate browser profile or disable the stable copy while testing.
2. Sign in through your university’s official portal. Open **My courses** or a course you can access and wait for it to load.
3. Click **Course Downloader for Moodle (Preview)** on the toolbar. The extension detects supported portals from the active tab. Enabled portals scan automatically. For a new portal, confirm the preselected domain and click **Allow site**. Review any file storage host in the browser prompt. If automatic detection is unavailable, select the exact address manually. Never substitute another university.
4. Reopen the extension if the permission prompt closed it. Click **Clear**, select one permitted file and try downloading it. If your course uses a separate Moodle folder, open it and rescan.
5. To withdraw access, use your browser’s extension settings or remove the preview. Unpacked builds require manual updates.

If your portal is missing, [request support](CONTRIBUTING.md) with its public homepage only. Never share credentials or private course links.

| Pick individual files | Select several courses |
| :---: | :---: |
| <img src="docs/images/course.png" alt="A sample astronomy course showing individual PDF selections and completed downloads" width="390"> | <img src="docs/images/my-courses.png" alt="Six fictional courses with 44 PDFs selected and a separate folder for each course" width="390"> |

*Previews use fictional courses and simulated download statuses. No student account data is pictured.*

## University support and test results

**Checked 20 December 2026.** The preview recognizes the sites below. UTM is enabled by default. The other nine portals require your permission.

| University or institution | Portal | Simulation | Live verification |
| --- | --- | --- | --- |
| Universiti Teknologi Malaysia (UTM) | [eLearning](https://elearning.utm.my/) | Batch and folder passed | **Signed-in dashboard scan** on Preview 2. Live PDF download on stable v1.2.0. |
| Queen Mary University of London | [QMplus](https://qmplus.qmul.ac.uk/course/view.php?id=3037) | Folder passed | **Guest download**. Found 30 resources and verified one public PDF. |
| Guildhall School of Music & Drama | [Moodle](https://moodle.gsmd.ac.uk/course/view.php?id=429) | Folder passed | **Guest scan**. Found seven resources. No download tested. |
| Multimedia University (MMU) | [eBwise](https://ebwise.mmu.edu.my/) | Batch and folder passed | **Automatic site selection** on the public homepage. Private courses unverified. |
| Universiti Malaya (UM) | [SPeCTRUM](https://spectrum.um.edu.my/) | Folder passed | **Public homepage only**. Recommendations were skipped. |
| Universiti Sains Malaysia (USM) | [eLearn](https://elearning.usm.my/sidang2627/) | Folder passed | **Public homepage only**. |
| Universiti Putra Malaysia (UPM) | [PutraBLAST](https://learninghub.upm.edu.my/blastdip/) | Folder passed | **Public homepage only** on the Learning Hub domain. |
| Universiti Kebangsaan Malaysia (UKM) | [UKMFolio v2](https://ukmfoliov2.ukm.my/) | Folder passed | **Public homepage only** after redirect to UKMFolio v2. |
| Monash University | [Moodle](https://learning.monash.edu/) | Folder passed | **Sign-in page only**. No account used. |
| Mount Orange University (Moodle demo) | [Demo site](https://school.moodledemo.net/) | Folder passed | **Public homepage only**. No demo account used. |

**Folder** means the scanner found the expected files on a simulated Moodle folder page. **Batch** means six sample files were saved into four course folders. Both tests used local sample data. They do not establish access to real student accounts.

Live guest checks used a test build with site permissions predeclared. **The browser’s native permission approval and signed-in downloads outside UTM remain unverified.**

[Full test details and known limitations](COMPATIBILITY.md)

## Install

### 1. Download and extract the ZIP

1. [Download the current main ZIP](https://github.com/notEhEnG/course-downloader/archive/refs/heads/main.zip) for automatic portal detection. The [published Preview 1](https://github.com/notEhEnG/course-downloader/releases/tag/v1.3.0-preview.1) uses manual selection. The stable v1.2.0 release only supports UTM.
2. Open your Downloads folder. On **Windows**, right-click the ZIP and choose **Extract All**. On **macOS**, double-click it. On **Linux**, use your file manager's **Extract** option.
3. Put the extracted folder somewhere permanent, such as **Documents → Course Downloader**. Open it once. You should see `manifest.json`, `course.js`, and the `background`, `icons` and `popup` folders together.
4. Keep that folder in place. The browser runs the extension from there. You can remove the ZIP after installation.

### 2. Open your browser's extension manager

Use a current **desktop** browser. Copy the address from your row into the browser's address bar and press **Enter**. These internal addresses only work in the matching browser.

| Browser | Address or menu | Setup |
| --- | --- | --- |
| [Google Chrome](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked) | `chrome://extensions` | Turn on **Developer mode** at the top right. Click **Load unpacked**. |
| [Microsoft Edge](https://learn.microsoft.com/en-us/microsoft-edge/extensions/getting-started/extension-sideloading) | `edge://extensions` | Turn on **Developer mode**. Click **Load unpacked**. You can also go through **Extensions → Manage extensions**. |
| [Brave](https://support.brave.app/hc/en-us/articles/360017909112-How-can-I-add-extensions-to-Brave) | `brave://extensions` | Turn on **Developer mode** and choose **Load unpacked**. |
| [Opera](https://help.opera.com/en/extensions/testing/) or Opera GX | `opera://extensions` | Enable **Developer mode**. Choose **Load unpacked** or **Load unpacked extension**. |
| [Vivaldi](https://help.vivaldi.com/desktop/appearance-customization/extensions/) | **Vivaldi menu → Tools → Extensions** | Enable **Developer mode** and click **Load unpacked**. |
| Chromium or another Chromium-based desktop browser | **Menu → Extensions → Manage extensions** | If both **Developer mode** and **Load unpacked** are available, try the same steps. Some browsers or managed devices block local extensions. |

### 3. Select the folder and pin the extension

1. In the folder picker, choose the **extracted folder containing `manifest.json`**. Select the whole folder, leaving the file inside it. Click **Select Folder**, **Open** or the equivalent button.
2. Check that **Course Downloader for Moodle (Preview)** appears in the extension manager and is enabled.
3. Open the **Extensions** menu in your toolbar. Pin the downloader or choose **Show in toolbar** if available. You can also open it directly from that menu.

**Browser coverage** — See [the preview test results](COMPATIBILITY.md). Brave, Opera, Opera GX, Vivaldi and other Chromium browsers have installation guidance here but remain unverified.

**Firefox, Safari, phones and tablets** — This release targets desktop Chromium browsers. [Firefox uses a different background script setup](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/background). There is no [Safari build](https://developer.apple.com/documentation/safariservices/running-your-safari-web-extension) or supported mobile package. Use a supported desktop browser for this ZIP.

## Download your first file

1. Sign in to your university’s Moodle portal in the same browser profile where you installed the extension.
2. Open a course and wait for its sections to load. Click the downloader icon.
3. PDFs start selected. For a first test, click **Clear** and tick just one file. The arrow beside a file opens its original portal link.
4. Click **Edit** beside the destination to rename the course folder or group files by week or chapter. Click **Save**.
5. Check the number on the **Download** button, then click it. You can close the popup while the browser stays open. Reopen it to check progress, cancel remaining files or choose **Retry failed**.

<details>
<summary><strong>Preview the folder settings</strong></summary>

<img src="docs/images/folder.png" alt="Folder editor showing a fictional course name, a week grouping option and the resulting download path" width="390">

For example, a file might be saved as `Downloads/DEMO1101 - Introduction to Astronomy/Week 1/Solar system.pdf`. With grouping off, the file goes directly into its course folder.

</details>

## Download several courses

1. Open **My courses** on an enabled portal. Set the page filter to **All** if needed. Wait for the course cards to load, then open the downloader.
2. Review the totals. Expanding a course lets you select individual files. Untick a course to skip it.
3. To include slides, documents or spreadsheets, change **PDFs** to **All files**, then tick the selection box at the top if it shows a dash. Changing the filter alone doesn't select the extra files.
4. Check the folder count and the total on the download button. **Only checked files matching the current search and file type will download.** Clear the search if you want the full selection.
5. Click **Download** once. Each selected course gets its own folder. If the portal splits your courses across pages, repeat on the next page.

The scanner can find collapsed sections that are already loaded. It cannot access restricted materials or sections the site has not loaded. Use it only for files you have permission to save and keep course materials private.

## Troubleshooting

| Problem | What to try |
| --- | --- |
| “Manifest file is missing” | Extract the ZIP and choose the folder where you can see `manifest.json`. Check inside any extra folder created by your ZIP app. |
| “Reload to finish the update”, “optional_host_permissions is not iterable” or “MoodleSites is not defined” | Finish any downloads, then click **Reload extension** or use **Reload** on the extension card in your browser. Reopen the popup. If the error persists, check that you extracted the whole update, including `manifest.json` and `sites.js`, into the folder the browser loaded. |
| No **Load unpacked** button | Check Developer mode on the extensions page. If your device is managed, ask the administrator or use a permitted personal browser. |
| No courses or files appear | Check the portal permission, open the course, let it load and press the popup's rescan button. Try **All files**. |
| Downloads fail or the login expires | Sign in again in the same profile, reload the course, then use **Retry failed**. Check the browser's Downloads page for interrupted files. |
| A save dialog appears for every file | If you want automatic saves, look in your browser's Downloads settings for the option to ask where to save each file. This preference affects all downloads. |
| Existing files get a number like (1) | The browser keeps both copies. Select only the files you need before starting another batch. |

## Update or remove

**Update manually.** Finish any downloads first. Extract the [current main ZIP](https://github.com/notEhEnG/course-downloader/archive/refs/heads/main.zip) and copy the contents of the inner folder into the existing preview folder. Keep `manifest.json` at the same level. Click **Reload** on the downloader card and refresh your course tab.

**Remove.** In the extension manager, choose **Remove** on the downloader card. Your downloaded course files stay on your device.

[Report a problem](https://github.com/notEhEnG/course-downloader/issues) with your browser version and the steps that failed. Public reports are visible to others. Redact personal details, course names, filenames and private links. Never post login details, cookies or tokens.

## Help and project policies

[Support and acceptable use](SUPPORT.md) · [Privacy](PRIVACY.md) · [Report a security concern](SECURITY.md) · [Feedback and contributions](CONTRIBUTING.md) · [Release checklist](.github/RELEASING.md)

## Disclaimer and responsible use

**Please respect your university’s terms of use, acceptable use policy, academic integrity rules and course instructions.** Use your own account or an explicitly public guest course. Only save materials you are authorized to download. If your institution restricts automated or bulk downloads, follow those restrictions. Never bypass access controls.

**Copyright and privacy.** Lecture slides, recordings, assessments and other materials may be protected by copyright or confidentiality rules. Rights remain with their respective holders. Access to a course does not itself grant permission to share, upload, sell or redistribute its contents. Respect applicable licences and [copyright rules](https://www.wipo.int/en/web/copyright/faq-copyright). Keep personal information and restricted files private, especially on shared devices.

**Independent project.** This extension is not affiliated with or endorsed by Moodle or any listed institution. Names and trademarks belong to their respective owners. The software is provided as is, without a guarantee of compatibility, completeness or continued availability. You are responsible for how you use it and for checking your saved files.
