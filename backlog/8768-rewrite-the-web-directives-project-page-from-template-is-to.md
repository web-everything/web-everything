---
bornAs: xi3px08
kind: task
status: open
scope: ["we:src/_includes/project-webdirectives.njk"]
dateOpened: "2026-12-25"
tags: []
---

# Rewrite the Web Directives project page from template is to CustomTemplateType

The Web Directives project page we:src/_includes/project-webdirectives.njk still teaches the retired template is form and only carries a note. Left to file by #8755.

## Acceptance

- [A1] **Executable**: the built page shows `CustomTemplateType` in its examples and no `<template is>` form, checked by a test under we:scripts/__tests__/.

## Non-goals

- [N1] Changing Frontier UI's classes.

## Edge cases this change must handle

1. **Untrusted text**: n/a: repository content.
2. **Truncated reads**: n/a: none.
3. **Shared state files**: n/a: none.
4. **Fail closed**: the test fails if the page is not built or found.
5. **Identity scoping**: n/a: none.
6. **State over time**: n/a: none.
7. **Who wrote it**: n/a: none.
