# Security and responsible reporting

Use the [latest stable release](https://github.com/notEhEnG/course-downloader/releases/latest). Only install a local extension folder you trust. Check the requested sites and permissions before loading a new version.

The extension has an optional site picker. Only enable the domain you recognize. For Kolektif, the shared `lwfiles.mycourse.app` file host is a separate request for visible attachments. See the [LearnWorlds guide](LEARNWORLDS.md). For QMplus, the prompt includes the specific file storage address listed in [PRIVACY.md](PRIVACY.md). If the requested sites differ, decline and verify the package. No tester needs to provide another person with an account, course files or a signed download link.

## If something looks wrong

1. Stop the batch and disable the extension through your browser's extension manager.
2. If you typed credentials into an unexpected page or exposed a session, contact your university's IT support through its official channels.
3. For a possible security issue, use **Security → Report a vulnerability** on this repository if the option is available. Otherwise [request a private contact channel](https://github.com/notEhEnG/course-downloader/issues/new?template=bug_report.yml&title=Private%20contact%20requested&report=Private%20contact%20requested) with only the words “Private contact requested”. Wait for a private channel before sending details.

Do not publish steps that could compromise an account. Never provide a password, one-time code, student ID, matric number, cookies, session exports, private URLs, raw network captures or course material, even in a private report. Use a fictional course on a test site you control to demonstrate the problem.

## Account boundaries

Sign in through your institution or its official identity provider. The extension does not need a separate account or access to the browser's cookie store. Browsers attach session credentials to permitted requests. Your institution can log course access and file downloads.

The developer cannot see your credentials through the extension. The developer can see what you choose to submit on GitHub. See the [privacy notice](PRIVACY.md) for the data processed on your device and the scope of the browser's download permission.
