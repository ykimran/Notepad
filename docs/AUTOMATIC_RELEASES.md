# Automatic Notepad releases

**Owner workflow convention:** A request to “build” Notepad means build, validate, and publish a public release for Android and Windows. Use a preview-only build only when the owner explicitly requests a preview or requests no release.

The release workflow lives on the active source branch, `biometric-pin-motion`.
A push changing `.github/notepad-release.json` requests a new GitHub release; other source pushes do not publish anything. Set the Android version code/name and bundled release notes before requesting the release.

## One-time owner setup

Create the encrypted repository Actions secret `NOTEPAD_SIGNING_BUNDLE`.
The secret is a JSON object containing the existing PKCS12 keystore (base64, key alias `memento`) and its password. It must be supplied through GitHub's encrypted secret API, not a commit, issue, public artifact or build log.
Use the existing release key, not a newly generated one. Keep a secure offline backup. Only trusted collaborators should have write access to the repository.

## Request a release

Create or update `.github/notepad-release.json` and commit it directly to the active branch at the intended source revision, for example:

```json
{
  "tag": "v0.15",
  "version_code": 15,
  "notes": "Release notes for v0.15"
}
```

The workflow builds an unsigned APK in a job without signing credentials. A separate signing job does not check out project source and receives the signing secret only for signing. It checks the package, version, alignment and existing certificate before creating the new release using GitHub's built-in job token. The APK is attached to GitHub Releases; it is not uploaded into Git object storage.

No personal access token is needed by the workflow. If a build or signature check fails, no release is published. Inspect the Actions run and fix the failure before requesting another release. Android users can update through Settings without a GitHub login.
