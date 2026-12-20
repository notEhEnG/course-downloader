# UTM eLearning PDF Downloader

Save lecture notes from one course or several at once. Choose the files you want, then let the extension sort them into course folders while you keep browsing.

**[Download v1.2.0 for desktop (.zip)](https://github.com/notEhEnG/course-downloader/releases/download/v1.2.0/course-downloader-1.2.0.zip)**  ·  [Installation](#install)  ·  [Privacy](PRIVACY.md)  ·  [All releases](https://github.com/notEhEnG/course-downloader/releases)

Works with [UTM eLearning](https://elearning.utm.my/). No GitHub account, terminal, Git or other software is needed. This is an independent project, unaffiliated with UTM.

> **Your sign-in stays with UTM.** The extension uses your existing browser session. It does not ask for your password or send your password, matric number, student ID, cookies or course list to the developer. UTM can still log activity on its own site. [See what the extension reads and stores](PRIVACY.md).

| Pick individual files | Select several courses |
| :---: | :---: |
| <img src="docs/images/course.png" alt="A sample astronomy course showing individual PDF selections and completed downloads" width="390"> | <img src="docs/images/my-courses.png" alt="Six fictional courses with 44 PDFs selected and a separate folder for each course" width="390"> |

*Previews use fictional courses and simulated download statuses. No student account data is pictured.*

## Install

### 1. Download and extract the ZIP

1. [Download course-downloader-1.2.0.zip](https://github.com/notEhEnG/course-downloader/releases/download/v1.2.0/course-downloader-1.2.0.zip). On the [release page](https://github.com/notEhEnG/course-downloader/releases/tag/v1.2.0), choose that file under **Assets**. Skip the two **Source code** archives.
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
2. Check that **UTM eLearning PDF Downloader** appears in the extension manager and is enabled.
3. Open the **Extensions** menu in your toolbar. Pin the downloader or choose **Show in toolbar** if available. You can also open it directly from that menu.

**Compatibility in v1.2.0** — The extracted ZIP was tested in Chrome 159 and Edge 159 on Windows using sample courses. Live UTM scanning and a single authenticated download were checked in Chrome. Brave, Opera, Opera GX, Vivaldi and other Chromium browsers have installation guidance here but remain unverified.

**Firefox, Safari, phones and tablets** — This release targets desktop Chromium browsers. [Firefox uses a different background script setup](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/background). There is no [Safari build](https://developer.apple.com/documentation/safariservices/running-your-safari-web-extension) or supported mobile package. Use a supported desktop browser for this ZIP.

## Download your first file

1. Sign in at [UTM eLearning](https://elearning.utm.my/) in the same browser profile where you installed the extension.
2. Open a course and wait for its sections to load. Click the downloader icon.
3. PDFs start selected. For a first test, click **Clear** and tick just one file. The arrow beside a file opens its original UTM link.
4. Click **Edit** beside the destination to rename the course folder or group files by week or chapter. Click **Save**.
5. Check the number on the **Download** button, then click it. You can close the popup while the browser stays open. Reopen it to check progress, cancel remaining files or choose **Retry failed**.

<details>
<summary><strong>Preview the folder settings</strong></summary>

<img src="docs/images/folder.png" alt="Folder editor showing a fictional course name, a week grouping option and the resulting download path" width="390">

For example, a file might be saved as `Downloads/DEMO1101 - Introduction to Astronomy/Week 1/Solar system.pdf`. With grouping off, the file goes directly into its course folder.

</details>

## Download several courses

1. Open **My courses** in UTM eLearning. Set the page filter to **All** if needed. Wait for the course cards to load, then open the downloader.
2. Review the totals. Expanding a course lets you select individual files. Untick a course to skip it.
3. To include slides, documents or spreadsheets, change **PDFs** to **All files**, then tick the selection box at the top if it shows a dash. Changing the filter alone doesn't select the extra files.
4. Check the folder count and the total on the download button. **Only checked files matching the current search and file type will download.** Clear the search if you want the full selection.
5. Click **Download** once. Each selected course gets its own folder. If UTM splits your courses across pages, repeat on the next page.

The scanner can find collapsed sections that are already loaded. It cannot access restricted materials or sections the site has not loaded. Use it only for files you have permission to save and keep course materials private.

## Troubleshooting

| Problem | What to try |
| --- | --- |
| “Manifest file is missing” | Extract the ZIP and choose the folder where you can see `manifest.json`. Check inside any extra folder created by your ZIP app. |
| No **Load unpacked** button | Check Developer mode on the extensions page. If your device is managed, ask the administrator or use a permitted personal browser. |
| No courses or files appear | Open the course on `elearning.utm.my`, let it load and press the popup's rescan button. Try **All files**. |
| Downloads fail or the login expires | Sign in again in the same profile, reload the course, then use **Retry failed**. Check the browser's Downloads page for interrupted files. |
| A save dialog appears for every file | If you want automatic saves, look in your browser's Downloads settings for the option to ask where to save each file. This preference affects all downloads. |
| Existing files get a number like (1) | The browser keeps both copies. Select only the files you need before starting another batch. |

## Update or remove

**Update manually.** Finish any downloads first. Extract the [latest release](https://github.com/notEhEnG/course-downloader/releases/latest) and copy its contents into the same extension folder, replacing the previous extension files. Keep `manifest.json` at the same level. Return to your browser's extension manager, click **Reload** on the downloader card and refresh UTM eLearning.

**Remove.** In the extension manager, choose **Remove** on the downloader card. Your downloaded course files stay on your device.

[Report a problem](https://github.com/notEhEnG/course-downloader/issues) with your browser version and the steps that failed. Public reports are visible to others. Redact personal details, course names, filenames and private links. Never post login details, cookies or tokens.

## Help and project policies

[Support and acceptable use](SUPPORT.md) · [Privacy](PRIVACY.md) · [Report a security concern](SECURITY.md) · [Feedback and contributions](CONTRIBUTING.md) · [Release checklist](.github/RELEASING.md)
