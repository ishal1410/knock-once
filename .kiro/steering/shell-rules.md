---
inclusion: always
---

# Shell rules

- Read and search files only with the built-in tools (read file, search). Never through the shell.
- Write files only with the built-in write and edit tools. Never write files from the shell.
- The shell is only for these commands:
  - `npx --no-install vitest`, `npx --no-install tsc`
  - `npm test`, `npm run build`, `npm run haunt-check`
  - `npm install -D <pkg>`
  - `git add <files>` (list the files; never `git add -A` or `git add .`)
  - `git rm --cached` when a task asks for it
  - `git commit`, `git status`, `git log`
- Never use `echo`, `cd`, `cat`, `ls`, `Select-String`, `Get-Content`, `git ls-files` or similar.
