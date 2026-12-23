# LearnWorlds on Kolektif

**v1.14.1 · 23 December 2026 · Experimental**

This first LearnWorlds integration is limited to **kolektif.org**. It helps you save direct attachments offered by the open lesson. The authenticated player has not been independently tested with an enrolled MAHSA or UKM student account.

## Which site should I choose?

| Where you study | Choose in the extension | What it scans |
| --- | --- | --- |
| MAHSA e-Learning or UKMFolio | MAHSA University or Universiti Kebangsaan Malaysia | The current Moodle course, folder or dashboard |
| MAHSA Programmes or UKM Programmes on [Kolektif](https://kolektif.org/) | Kolektif · LearnWorlds | Download links visible in the current course player or lesson |

<img src="docs/images/learnworlds-picker.png" width="440" alt="Searching MAHSA shows its Moodle site and the separate Kolektif option">

## Try one lesson

After you allow Kolektif, supported lesson pages can prepare attachment controls locally before you click the extension. The popup checks current visibility and links. Preparation never opens menus, requests files or visits other lessons.

1. Sign in at your institution as usual. On Kolektif, choose the programme, enter an enrolled course and open a learning activity.
2. Look for the paperclip near the lesson title. Expand the attachment list first. Open the extension, confirm **kolektif.org** and choose **Allow site**. Reopen the popup if the permission prompt closed it.
3. If a matching file uses **lwfiles.mycourse.app**, **Allow files** requests separate permission for this shared host. If you decline, first-party links remain available. Choose **Show in lesson** to locate the original control when available.
4. Review the PDFs. Switch to **All files** to see other supported formats. Try one small file before saving a ZIP. The eye button previews a downloadable PDF.
5. Open the next lesson yourself and rescan. The extension does not advance your course, mark activities complete or scan all enrolments on Kolektif.

<p>
  <img src="docs/images/learnworlds-access.png" width="45%" alt="A fictional course shows one PDF and a separate request to access the shared host">
  <img src="docs/images/learnworlds-lesson.png" width="45%" alt="Two fictional PDFs selected for one ZIP in the lesson">
</p>

The screenshots above use sample material. LearnWorlds lets schools customize their player.

### If a file is missing

- **Only a button or paperclip appears.** Use **Show in lesson** when available. It locates the visible control for you. Use the site’s own button, then rescan if the menu exposes links.
- **No PDFs found.** Try **Show all files**. A displayed PDF, embedded viewer or video stream does not automatically provide a downloadable attachment.
- **Access expired.** Reopen the activity and rescan. Sign-in pages, redirects, other storage providers and links outside the supported folder are excluded. The extension does not recover files from player internals.
- **A file appears new again.** Matching uses a local hash of the attachment URL, including its query. A refreshed link can look new. A replacement at the same URL can look unchanged. Check an individual saved file to download it again.

Use this feature only where your course, school and platform permit local copies and bulk downloading. Respect access controls, watermarking, copyright and confidentiality. Do not send passwords, private URLs or course files in bug reports.

## Evidence and limits

| Check | Observed result |
| --- | --- |
| Public pages in signed-out Chrome | The MAHSA and UKM programme catalogues and a public course page returned HTTP 200. They loaded LearnWorlds scripts and exposed no qualifying attachments. No login or enrolment was attempted. |
| File host | Public page assets on all three pages shared one school folder on `lwfiles.mycourse.app`. That observation does not establish where enrolled lesson files are hosted. The extension accepts only matching public-folder file links on that host. |
| Local browser simulation | Both permission choices, catalogue guidance, a paperclip, button-only controls, direct and hosted PDFs, DOCX filtering, PDF preview and a two-file ZIP were exercised with synthetic HTML, simulated grants and local responses. The ZIP was checked with Python after the popup closed. |
| Unverified | Real signed-in course markup, actual school download settings, native optional-permission acceptance, authenticated file hosts, and LearnWorlds sites other than Kolektif. |

For maintainers, see [the scanner](popup/learnworlds.js), [host rules](sites.js), [file checks](background/resources.js), [offline integration test](tests/learnworlds-browser.cjs) and [release checklist](.github/RELEASING.md). To report a mismatch, describe whether you saw a paperclip, a file link or a button. Share no session data.

## Sources checked on 21 December 2026

### Kolektif and university sites

- [Kolektif](https://kolektif.org/) lists **Courses → MAHSA Programmes** and **Courses → UKM Programmes**. The public programme paths checked were `/mahsa` and `/ukm`. The public example was **MPU3173 – Pengajian Malaysia 3**. Use the site's own navigation to enter a lesson.
- The **Terms & Conditions** page on Kolektif covers reuse, permissions and links in sections 4–8. Its **Privacy** page describes the school's handling of personal data and cookies. Review both on the site before saving materials.
- [MAHSA e-Learning](https://newelearn.mahsa.edu.my/moodle/) and [UKMFolio](https://ukmfoliov2.ukm.my/) are separate Moodle destinations. Authorizing either does not grant access to Kolektif.

### LearnWorlds documentation

| Primary source | How it informs this feature |
| --- | --- |
| [Learner support guide](https://support.learnworlds.com/support/solutions/articles/5000691095-learnworlds-student-support-guide) | Enrolled products and the student login flow |
| [Downloading attachments in the course path](https://support.learnworlds.com/support/solutions/articles/12000086919-how-can-users-download-attached-files-in-the-course-path) | Expand the attachment icon to reveal individual files |
| [Adding digital downloads](https://support.learnworlds.com/support/solutions/articles/12000041754) | Companion files and the documented player elements `.unit-attachments-wrapper-icon` and `#unitAttachments` |
| [Supported learning activities](https://support.learnworlds.com/support/solutions/articles/5000652836-learning-activities-supported-by-learnworlds) | Lessons can contain many formats, including content that stays in the player |
| [PDF learning activities](https://support.learnworlds.com/support/solutions/articles/5000694081-how-to-upload-a-pdf-file-to-your-courses-pdf-learning-activity-) | A PDF lesson and its additional downloads are separate |
| [Copyright protection and watermarks](https://support.learnworlds.com/support/solutions/articles/12000053708-how-to-protect-the-copyright-of-your-videos-and-pdfs-watermarks) | Course authors control PDF download, copy and print settings |
| [Player customization and navigation](https://support.learnworlds.com/support/solutions/articles/12000053451) | Schools can require lesson order and prerequisites |
| [Offline video in the mobile app](https://support.learnworlds.com/support/solutions/articles/12000089188) | App-only offline playback does not imply a browser file download |

### Browser implementation references

- Chrome’s [optional permissions](https://developer.chrome.com/docs/extensions/reference/api/permissions), [cross-origin requests](https://developer.chrome.com/docs/extensions/develop/concepts/network-requests) and [scripting API](https://developer.chrome.com/docs/extensions/reference/api/scripting) explain the two host grants and the active-page scan.
- Chrome’s [downloads](https://developer.chrome.com/docs/extensions/reference/api/downloads) and [storage](https://developer.chrome.com/docs/extensions/reference/api/storage) references cover download status, temporary session state and local history.
- MDN’s [download attribute](https://developer.mozilla.org/en-US/docs/Web/API/HTMLAnchorElement/download) and [element visibility](https://developer.mozilla.org/en-US/docs/Web/API/Element/checkVisibility) explain why the scanner checks both link intent and visibility. A suggested filename alone cannot prove a server will deliver the file.
