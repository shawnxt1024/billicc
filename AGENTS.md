# Repository Guidelines

## Project Structure

Bilicc uses React and TypeScript in src/, Vite assets in public/, and a Tauri 2 desktop shell in src-tauri/. The standalone preview is a snapshot. Keep tests in tests/ and design notes in docs/.

## Build, Test, and Development Commands

Use Node.js 22.12+ and npm from the repository root. Run npm ci, npm run dev for browser development, npm run check for types, npm test for core tests, npm run test:player for jsdom category, search, personal feed, settings and playback tests, and npm run build for dist/. Windows desktop development requires stable MSVC Rust, Visual Studio C++ Build Tools, Windows SDK and WebView2. Use npm run tauri -- dev to launch or npm run tauri -- build for a release.

Run npm run dictionary after changing scripts/dictionary.mjs. Keep the generated local dictionary and the third-party license together.

## Coding Style and Naming

Follow the selected language's standard formatting and naming conventions. Configure indentation in the project formatter so contributors and editors apply the same rules. Include the formatter and linter commands in this guide when adding those tools.

## Testing Guidelines

The Node.js test runner executes tests/core.test.mjs against the compiled core. Cover observable behavior. Name tests after observable outcomes, such as `rejects_empty_input`. For bug fixes, verify that the regression test fails before the fix and passes afterward.

## Commits and Pull Requests

Git history is unavailable in this workspace. As a starting convention, use a short imperative subject such as `Add local development setup`. Keep each commit focused on one change.

In the pull request, explain the change, link any related issue, and list the checks you ran with their results. Include screenshots for visible interface changes. Flag any checks you could not run and explain why.
