# Learning portal coverage

**v1.15.1** lists 34 Moodle hosts and one experimental LearnWorlds site, [Kolektif](LEARNWORLDS.md). UTM is the only default. All others require opt-in access. Manipal Malaysia is shown separately as pending. The [earlier v1.2.0 release](https://github.com/notEhEnG/course-downloader/releases/tag/v1.2.0) supports UTM only.

## Malaysian portals added in v1.15.0

Checked **24 December 2026**. This release adds 23 optional Moodle hosts across 14 universities. If a university has multiple sites, sign in through its official directory and open the extension on your course page to select the correct host. Each host needs its own grant.

**Offline verification** — On each new host, Chrome scanned a fictional course and saved two sample PDFs together. Python verified each ZIP and both PDF signatures. These tests simulated host grants and web responses. **Live downloads and assignment detection behind university sign-in remain unverified.**

| University | Portal and public evidence |
| --- | --- |
| Asia Pacific University (APU) | [Moodle](https://lms2.apiit.edu.my/) uses the APIIT domain in the [November 2026 orientation guide](https://publicwebsite-media.apu.edu.my/assets/2026-10/2026Nov_Level%201%20Orientation%20Guide.pdf#page=9). |
| International Islamic University Malaysia (IIUM) | [iTa'LeEM](https://italeemc.iium.edu.my/) lists the 2026/27 session. Use the current portal, separate from previous sessions. |
| IMU University | [eLearn](https://elearn.imu.edu.my/) is the [Moodle portal identified by IMU support](https://elearnzone.imu.edu.my/eticketing/kb/faq.php?id=49). |
| University of Nottingham Malaysia | The [student guide](https://www.nottingham.ac.uk/studentservices/services/moodle.aspx) links to [Moodle](https://moodle.nottingham.ac.uk/) for Malaysia, the UK and China. |
| Taylor's University | The [official login instructions](https://docs-mytimes.taylors.edu.my/index.php/introduction/93-log-in-to-mytimes) point to [myTIMeS](https://mytimes.taylors.edu.my/login/index.php). A browser verification page limited the public check. |
| Universiti Malaysia Pahang Al-Sultan Abdullah (UMPSA) | [KALAM](https://kalam.umpsa.edu.my/) displayed session 26271 on the current UMPSA domain. |
| Universiti Malaysia Sabah (UMS) | The [UMS access notice](https://www.ums.edu.my/v6/index.php/ms/pengumuman/maklumat-pautan-akses-sistem-itel-moodle-5-0-dan-itel-arkib) identifies [iTEL](https://itel.ums.edu.my/) for Moodle 5.0. The archive is excluded. Direct access timed out during this check. |
| Universiti Malaysia Sarawak (UNIMAS) | [eLEAP directory](https://eleap.unimas.my/) — [undergraduate](https://eleap.unimas.my/login/index.php), [postgraduate](https://pg.unimas.my/login/index.php) and [pre-university](https://prau.unimas.my/login/index.php). |
| Universiti Sultan Zainal Abidin (UniSZA) | [KeLIP directory](https://kelip.unisza.edu.my/) — [diploma and degree](https://kelipundergrad.unisza.edu.my/), [foundation](https://kelipfoundation.unisza.edu.my/), [offshore](https://kelipoffshore.unisza.edu.my/), [postgraduate](https://kelippostgrad.unisza.edu.my/) and [medicine](https://kelipmedic.unisza.edu.my/). All five redirected to university sign-in. |
| Universiti Sains Islam Malaysia (USIM) | [GOALS](https://goals.usim.edu.my/) opens the Moodle login page. |
| Universiti Tunku Abdul Rahman (UTAR) | [Server directory](https://wble.utar.edu.my/url.html) — Kampar [WBLE](https://wble-kpr.utar.edu.my/wble-kpr/login/index.php) and [eWBLE](https://ewble-kpr.utar.edu.my/login/index.php), Sungai Long [WBLE](https://wble-sl.utar.edu.my/wble-sl/login/index.php) and [eWBLE](https://ewble-sl.utar.edu.my/login/index.php). Use the university directory for foundation and postgraduate paths. The separate medical host failed certificate verification and is excluded. |
| Universiti Teknikal Malaysia Melaka (UTeM) | [ULearn hub](https://ulearn.utem.edu.my/hub/) and [UTeM's Moodle guide](https://ftmk.utem.edu.my/web/wp-content/uploads/2020/03/moodle_smartphone.pdf#page=10). The current semester path behind sign-in remains unverified. |
| Universiti Teknologi PETRONAS (UTP) | [ULearn](https://ulearn.utp.edu.my/) and its [public course catalogue](https://ulearn.utp.edu.my/course/index.php?categoryid=1) identify Moodle. |
| Universiti Utara Malaysia (UUM) | [Online Learning](https://learning.uum.edu.my/) redirected to the current session on 24 December 2026. The picker opens the university root so UUM can choose the session. |

## LearnWorlds on Kolektif

MAHSA and UKM each have a Moodle option and a separate Kolektif option. The public catalogues and a public course page were checked on 21 December 2026. A local course player simulation verified direct attachments, the separate file permission, preview and ZIP extraction. **Signed-in Kolektif downloads remain unverified.** See [the evidence and sources](LEARNWORLDS.md#evidence-and-limits).

## Moodle simulations

**v1.15.1** was checked in Chrome 159 on Windows with fictional courses. Tests covered separate regular and Incognito jobs, private session cleanup, embedded previews, cooldown controls, folder cancellation, concurrent type checks and long lists. UUM's public entry link was checked without credentials. Signed-in portal behavior and Edge remain unverified for this release.

**v1.15.0** passed offline Chrome 159 checks on Windows for Moodle folder scans on 34 hosts, campus selection, simulated site grants and server overload handling. A SPeCTRUM-style fixture detected six PDFs using encoded icons. The UM student report below covers a real PDF download separately. No signed-in university accounts or Edge were used for the automated checks.

**v1.14.3** was tested with fictional courses in Chrome 159 on Windows. Checks covered submitted status colors, high contrast, assignment countdowns, keyboard focus, short popups, private windows, separate files and ZIP previews for single and multiple courses. Run `node tests/scan-timing.cjs` for five offline scenarios. The harness measures scanner messages and completion time. It does not measure a live Moodle server. Signed-in portals and Edge remain unverified for this release.

**v1.14.0** was checked with fictional courses in Chrome 159 on Windows. Tests covered search controls, course filters, assignment warnings, download progress, history, settings, PDF zoom and compact layouts. The release keeps the same portal list, download behaviour and permissions. Signed-in portals and Edge remain unverified for this release.

**v1.13.2** was tested in Chrome 159 on Windows with fictional courses. Checks covered single-course and multi-course ZIPs, extraction, video playback and assignment cards. Offline tests simulated saving a video and a PDF alongside an unopened ZIP. Live signed-in portals and Edge remain unverified for this release.

**v1.13.0** supports preloading on My courses for all 11 Moodle portals once allowed. This includes existing grants. Chrome 159 on Windows was tested with fictional courses, including a slow UTM page, an in-progress scan and MAHSA’s Moodle installation path with simulated access. Automated checks cover registration for all listed sites, permission removal, private windows, data saver and the 12-course limit. Live signed-in portals, native permission acceptance and Edge remain unverified for this version.

**v1.12.0** was tested in Chrome 159 on Windows with fictional courses. Checks covered manual dashboard reuse with preloading off, retrying only missing courses or assignment lists, multi-word searches, selection across collapsed courses and download progress. Signed-in portals and Edge remain unverified for this version.

**v1.11.0** was checked in Chrome 159 on Windows with fictional Moodle courses. Tests covered English and Bahasa Melayu assignment labels, priority dots, inline and linked folders, tab-only type hints, cached scans and search in a 100-file list. Malay submission labels were checked against Moodle’s [4.5](https://download.moodle.org/langpack/4.5/), [5.0](https://download.moodle.org/langpack/5.0/) and [5.1](https://download.moodle.org/langpack/5.1/) language packs. Signed-in university accounts and custom translations remain unverified.

**v1.10.0** was tested in Chrome 159 on Windows with fictional UTM and MMU pages. Checks covered tab-only reuse, empty assignment indexes, the activities overview fallback, unavailable folders, duplicate links, the current Book chapter and switching to files during a scan. These are offline simulations. Live signed-in performance, course visibility and submission status remain unverified.

**v1.9.2** was checked in Chrome 159 on Windows with fictional courses. The checks covered repeat opens without extra Moodle requests, refresh, changes to the visible course list, the loading ring and reduced motion. Automated tests covered cache expiry and retries. Signed-in university performance remains unverified.

**v1.9.1** was checked in Chrome 159 on Windows with a simulated slow course. The checks covered switching views during a scan, automatic file display, final counts, keyboard focus and popup widths from 320 to 464 pixels. Signed-in university behavior remains unverified.

**v1.9.0** was checked on Windows in Chrome 159 using fictional UTM courses. Tests covered opening the popup during a scan, reusing results, forced updates, changed course filters and switching off preloading. The UTM My courses page starts at most two automatic requests at once. Opening the popup allows up to four. Other portals still scan on demand. **Live signed-in performance and submissions remain unverified.**

**v1.8.0** was checked in Chrome with fictional courses. Tests covered deadline ordering, course filters, duplicate course codes, unavailable courses, submitted and unknown states, and switching to file downloads. **Signed-in university assignment checks remain unverified.** Confirm deadlines and extensions in Moodle.

**v1.7.1** was checked in Chrome with fictional courses, assignment dates, PDF previews and ZIP downloads. These simulations check browser behavior. Real download speeds depend on the portal, connection and file sizes. No new portals or permissions were added.

On 21 December 2026, **v1.7.0** passed offline Chrome checks using fictional Moodle 4.5 and 5.x assignment layouts. The checks covered submitted, draft, reopened and unknown states, separate resubmission links, extensions and the 48-hour window. **Signed-in assignment checks remain unverified.** Themes and languages vary. Confirm dates in Moodle, especially if your profile and device use different time zones.

On 21 December 2026, **v1.5.4** passed offline Chrome scans of fictional UM and MAHSA folders with PDF, MP4 and off-site links. Tests also covered the MAHSA `/moodle/` path, a Moodle PDF wrapper, exact-host permissions and the disabled Manipal result. Signed-in downloads at these institutions remain unverified.

On 21 December 2026, **v1.5.3** was tested with fictional Moodle courses in Chrome. Checks covered the PDF default on course and dashboard scans, manual format changes, preview selection, keyboard navigation, history search, ZIP extraction, cancellation and retry. Recovery for separate files was tested with a shortened alarm after stopping the worker. No signed-in university accounts were used for these checks.

Chrome and Edge passed v1.4.0 tests using fictional Moodle courses, including selection, dashboard scanning, local history settings and PDF browsing. Chrome also opened the native side panel on the selected page. Signed-in university downloads remain unverified on v1.4.0.

Earlier portal tests covered all ten addresses. The folder scan used sample HTML with hidden resources, a PDF, a Word file, duplicate links and a link to a different host. The UTM and eBwise simulations also saved six sample files across four course folders after the popup closed. These checks verify how the code handles sample data. They cannot establish how a university’s private pages behave.

## What the README ticks mean

On 22 December 2026, the v1.13.0 extension scanned a fictional course for each of the 11 Moodle hosts in Chrome. Each test saved two sample PDFs in a ZIP. Python checked each archive and both PDF signatures. The [Kolektif test](tests/learnworlds-browser.cjs) also saved and checked a two-file ZIP. These checks used simulated permissions and responses.

**Live** tracks file downloads from real sites across versions. UTM has a verified PDF, MMU and UM have successful user tests, and QMplus has a guest PDF. A dash means we have no verified live download or user report for that portal. A public homepage or PDF link alone does not qualify.

The public checks on 22 December included Moodle pages at MMU, UM, MAHSA, USM, UKM and Mount Orange, guest courses at QMplus and Guildhall, and the Kolektif catalogue. [UPM describes its Moodle platform](https://cadelead.upm.edu.my/e_learning_upm/putrablast-14394?L=en). Monash redirected to sign-in, where the check stopped. Its [student guide](https://www.monash.edu/__data/assets/pdf_file/0016/2132341/systems-access-user-guide.pdf#page=19) identifies the Moodle site. No private accounts were used in these checks.

## Moodle live access and limits

| Portal | Evidence | Limit |
| --- | --- | --- |
| [UTM eLearning](https://elearning.utm.my/) | Preview 2 found all visible course cards on a signed-in dashboard. It also passed a simulated multi-course batch. | A live PDF was verified on stable v1.2.0. The Preview 2 dashboard check did not initiate downloads. |
| [MMU eBwise](https://ebwise.mmu.edu.my/) | An MMU user reported successful downloads on 21 December 2026. The maintainer confirmed a working MMU test on 22 December. The portal was also detected in an earlier public check. [MMU documents My courses](https://ebwise.mmu.edu.my/guide/?p=14177) and [folder resources](https://ebwise.mmu.edu.my/guide/?p=12379). | Community report. Version and file types unspecified. No independent signed-in MMU test. Legacy MMLS is unsupported. |
| [UM SPeCTRUM](https://spectrum.um.edu.my/) | On 24 December 2026, the maintainer confirmed that a UM student downloaded and opened a PDF using the extension. | User test. Version unspecified. Assignment detection and batch downloads remain unverified on live UM courses. |
| [MAHSA University e-Learning](https://newelearn.mahsa.edu.my/moodle/) | On 21 December 2026 the public Moodle site responded. With no login cookies, the resolver received HTTP 200, a PDF content type and a PDF signature for the [public student guide](https://newelearn.mahsa.edu.my/moodle/pluginfile.php/29886/mod_resource/content/12/LMS%20GUIDELINE%20FOR%20STUDENTS_2021.pdf). | Header check only. Private courses and dashboard downloads unverified. |
| [USM eLearn](https://elearning.usm.my/sidang2627/) | Public session homepage opened. | Enrolments and downloads unverified. |
| [UPM PutraBLAST](https://learninghub.upm.edu.my/hub2/PutraBLAST.html) | Opened the public programme chooser and [Diploma portal](https://learninghub.upm.edu.my/blastdip/). Search for UPM, PutraBLAST or Universiti Putra Malaysia. | Only `learninghub.upm.edu.my` is enabled on request. Separate On Campus and Foundation hosts are unsupported. Private courses unverified. |
| [UKM UKMFolio](https://ukmfolio.ukm.my/) | The public address redirected to [UKMFolio v2](https://ukmfoliov2.ukm.my/). Select the final hostname. | Enrolments and downloads unverified. |
| [Monash Moodle](https://learning.monash.edu/) | The portal redirected to university sign-in. The sign-in provider was outside the site list. | No sign-in attempted. Courses unverified. |
| [Mount Orange University](https://school.moodledemo.net/) | Moodle's public demo homepage opened. | No demo account used. |
| [Queen Mary University of London, QMplus](https://qmplus.qmul.ac.uk/course/view.php?id=3037) | A public guest course exposed 30 resources, including 24 labelled as PDFs. One guest PDF downloaded successfully and passed header and end-marker checks. | One public file, not a signed-in course batch. |
| [Guildhall School of Music & Drama](https://moodle.gsmd.ac.uk/course/view.php?id=429) | The guest course yielded seven unique resources under **All files**. | No files downloaded. |

Earlier tests used Chrome 159 on Windows with isolated profiles. For public web checks, the test manifest predeclared the listed permissions. The extension requests each optional portal on demand. The picker and simulated denial were checked separately. **Native permission acceptance and private non-UTM accounts remain unverified.** Edge 159 was used for a simulated UTM batch. Other browsers are unverified.

## Awaiting verification

[Manipal University College Malaysia](https://manipal.edu.my/) links to a [student portal](https://student.manipal.edu.my/auth). On 21 December 2026 we could not confirm the current Moodle course hostname. Searching for **MUCM** or **Manipal Malaysia** shows a disabled result. No access is requested. To help, [submit the public Moodle hostname](https://github.com/notEhEnG/course-downloader/issues/new?template=portal_request.yml) without course links, IDs or credentials.

## What a Moodle site needs

The scanner reads links and labels in rendered HTML. A matching Moodle version, an XML feed or a familiar login screen cannot guarantee compatibility. The extension looks for these features.

- A **My courses** page or course overview block with ordinary course links. Only cards loaded on that page are considered.
- Standard course, section, file, folder, Book chapter or page views with Moodle resource links or direct `pluginfile.php` documents. Hidden sections can work if their links already exist in the HTML. Select **Scan folders** on a course page or open a separately loaded section or chapter and rescan.
- A file response from the enabled site. Some institutions use external storage or a separate document viewer. The extension recognizes one specific QMplus storage host for file responses. It does not scan the storage host as a course site.

When a site changes theme or uses a custom viewer, check **All files** before reporting missing resources. Do not submit login details, personal identifiers, private links, page dumps or course files. See [how to report a compatibility problem](CONTRIBUTING.md).

## Rechecking

1. Run `node --test` from the repository root with Node 24 and Python 3 for the offline suite, including independent ZIP extraction. See the [release checklist](.github/RELEASING.md) for the Chrome test suites. Students do not need Node to install the extension.
2. Load the extracted extension in a separate browser profile. Confirm only UTM is initially enabled. Pick the exact portal and review the browser permission prompt.
3. Use your own permitted course or a public guest example. Compare the selection list to the visible resources, then try one small file. Verify its content and folder before using batches.
4. On a dashboard, check that unrelated recommendations are skipped, individual course selections work, and a failed course does not suppress other courses. Confirm that the selected portal can be disabled through the browser.

These universities and Moodle do not sponsor or certify the extension. See [permissions and privacy](PRIVACY.md) and [acceptable use](SUPPORT.md).
