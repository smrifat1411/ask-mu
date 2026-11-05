# Private Mirror Workflow

This folder is a **private mirror** of the premium MakerKit kit
`makerkit/next-supabase-saas-kit-turbo`. You pull premium updates from MakerKit
and push your own work to your private GitHub repo.

## Accounts & SSH keys

| Purpose            | GitHub account | SSH alias        | Key                          |
| ------------------ | -------------- | ---------------- | ---------------------------- |
| Premium (upstream) | musichen       | `github-mcn`     | `~/.ssh/id_rsa_4096_dev_p`   |
| Yours (origin)     | smrifat1411    | `github-mygit`   | `~/.ssh/id_ed25519`          |

Switch global git identity with: `gitaccswitch mcn` or `gitaccswitch mygit`.
This repo's local identity is pinned to **smrifat1411** so your commits are
attributed to you regardless of the global setting.

## Remotes

```text
origin    git@github-mygit:smrifat1411/next-supabase-saas-kit-turbo.git   # your private repo — PUSH here
upstream  git@github-mcn:makerkit/next-supabase-saas-kit-turbo.git        # premium — PULL here
```

## First-time push (one time only)

```bash
cd /Users/rifat/Desktop/WorkDir/Wb/next-supabase-saas-kit-turbo
ssh-add --apple-use-keychain ~/.ssh/id_ed25519   # only if auth fails
git push -u origin main
```

## Cloning fresh on a new machine (or re-clone)

A clone only sets up `origin` (your private repo). `upstream` and your local
commit identity are NOT part of the repo, so re-add them once:

```bash
git clone git@github-mygit:smrifat1411/next-supabase-saas-kit-turbo.git
cd next-supabase-saas-kit-turbo

git remote add upstream git@github-mcn:makerkit/next-supabase-saas-kit-turbo.git
git config user.name "smrifat1411"
git config user.email "smrifat1411@gmail.com"
```

Then `git pull upstream main` works as normal.

## Daily workflow

```bash
git pull upstream main      # get premium updates (musichen key, github-mcn)
# ... do your work, commit ...
git push origin main        # save to your private repo (smrifat key, github-mygit)
```

If a pull/push asks for a key passphrase, load the relevant key once into the
agent: `ssh-add --apple-use-keychain ~/.ssh/<key>` (see table above).

## Why Claude Code can't push for you

Claude's safety classifier blocks pushing the premium repo's contents to a
*different* account's repo (it reads as data exfiltration) and also blocks
Claude from writing its own permission rule to bypass that. This is a hard
boundary — a verbal "go ahead" to Claude does NOT clear it.

**To let Claude push in future sessions**, *you* (not Claude) add this to
`.claude/settings.local.json` (already gitignored):

```json
{
  "permissions": {
    "allow": ["Bash(git push:*)"]
  }
}
```

Until then, run `git push` yourself — it works without any block on your own
machine.
