# Release checklist

Students only need the [installation guide](../README.md). These steps are for maintainers.

## When to release

- Use a patch version for bug fixes, a minor version for compatible features and a major version for changes that require a new setup or break existing settings.
- Create a new tag for each release. Keep published ZIPs and tags intact so older links continue working.
- The ZIP contains only the runnable extension. Documentation, preview pictures, test data and local reports belong outside it.

## Prepare and test

1. Review the code, permissions and privacy notice. Set the same version in `manifest.json`, `README.md`, `PRIVACY.md`, `COMPATIBILITY.md`, `CHANGELOG.md` and release notes. Check that coverage claims match the tested build. Keep screenshots fictional.
2. Run `node --test` from the root. Use Python 3 for independent archive extraction checks. Run `node tests/browser-smoke.cjs`, `node tests/semester-browser.cjs` and `node tests/learnworlds-browser.cjs` with Playwright installed or `PLAYWRIGHT_PATH` set. All three take an unpacked extension directory as an optional argument. Test single files, a multi-course ZIP with the popup closed, extraction, MP4 playback, bulk skipping, cancellation and retry. Record which browsers and sites were actually tested.
3. Commit the reviewed files. From the repository root, replace `1.11.0` with the new version in this example. Build from the exact commit you intend to tag.

```sh
git archive --format=zip --output=course-downloader-1.11.0.zip HEAD manifest.json theme.css course.js sites.js background popup icons viewer ':(exclude)viewer/pdfjs/.gitattributes'
```

4. Update that file list if the extension adds runtime assets. Extract the archive into an empty directory. Confirm `manifest.json` is at its root and every runtime file matches the commit. Load this extracted copy into the target browsers and repeat the batch test.
5. Calculate the ZIP's SHA-256 checksum. Check that no personal information, authentication material, local paths, real course lists or extra files are present.

## Publish and verify

1. Confirm publication approval. Push the reviewed commit and verify the remote branch SHA.
2. In GitHub Releases, create a draft targeting that exact commit. Use a new version tag and attach a ZIP with the matching version. Mark a preview as a prerelease and keep the previous stable version available.
3. Include a short change summary, browser test coverage, install and update instructions, known limitations, privacy link and ZIP checksum. Distinguish the runnable ZIP from GitHub's source archives.
4. Publish after testing. Check the public release, tag commit, README links and asset. Download the hosted ZIP again and compare its SHA-256 with the tested ZIP.
