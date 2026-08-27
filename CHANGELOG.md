# Changelog

All notable changes to OpenCode Session Explorer are documented in this file.

## 0.5.8 - 2026-08-27

### Fixed

- Fixed truncated JSON returned by OpenCode when large machine-readable output is captured through a stdout pipe.
- CLI stdout is now written to a temporary file and read after the process exits, with temporary files removed automatically.

## 0.5.7 - 2026-07-28

### Added

- Added timeout, output-size protection, and diagnostic logging for OpenCode CLI calls.
- Added a registered VSCode URI for copied session Markdown links.
- Added Node.js tests for path matching, health classification, session deduplication, and export filenames.

### Changed

- Empty-session cleanup now verifies exported message data instead of relying on token counters alone.
- Session health cleanup now offers archive as the default action before permanent deletion.
- Batch exports now include a shortened session ID, deduplicate sessions, preserve remote URI schemes, and avoid overwriting existing files.
- Folder export now includes every session assigned to the folder instead of being limited by visible row truncation.
- Sessions in nested multi-root workspaces are assigned to the most specific workspace folder.
- Auto-refresh runs only while the Sessions view is visible and reuses concurrent session-list requests.
- Open and Fork actions start the resolved OpenCode executable with structured arguments instead of injecting a command into the user's shell.
- Sanitized exports prefer OpenCode's native `--sanitize` capability and retain a local fallback.
- Deleted sessions now remove stale local favorite and tag metadata.
- Reorganized and expanded the English and Simplified Chinese documentation.

### Fixed

- Fixed possible file loss when multiple sessions had the same export filename.
- Fixed invalid `opencode://` Markdown links.
- Fixed case-insensitive path matching on case-sensitive platforms.
- Fixed duplicate session display when nested folders are both opened as workspace roots.
- Fixed random terminal port selection without checking whether the port was available.
