# Kralnu Pixel Labs

A personal, touch-first pixel-art editor for Android phones and tablets, by
Kralnu Games. It exports real `.aseprite` files, so sprites open directly in
Aseprite on the laptop, plus PNG, GIF and game-ready sprite sheets.

Inspired by the familiar pixel-editor workflow. All code, icons and artwork
here are original. It is not affiliated with Aseprite or Igara Studio.

- **👉 Setup to-do list:** [docs/SETUP_CHECKLIST.md](docs/SETUP_CHECKLIST.md)
- **Install / build:** [docs/BUILD_AND_INSTALL.md](docs/BUILD_AND_INSTALL.md)
- **Google Drive:** [docs/GOOGLE_DRIVE_SETUP.md](docs/GOOGLE_DRIVE_SETUP.md) · laptop: [docs/POPOS_DRIVE.md](docs/POPOS_DRIVE.md)
- **GitHub publishing:** [docs/GITHUB_TOKEN.md](docs/GITHUB_TOKEN.md)
- **Bluetooth fallback:** [docs/BLUETOOTH_POPOS.md](docs/BLUETOOTH_POPOS.md)
- **Plan and decisions:** [docs/ROADMAP.md](docs/ROADMAP.md)
- **Testing (incl. checking files in Aseprite):** [docs/TESTING.md](docs/TESTING.md)
- **Using sprites in web games:** [docs/GAME_ASSETS.md](docs/GAME_ASSETS.md)
- **Handover notes:** [NOTES.md](NOTES.md)

## Security

This repo is public. It must never contain client secrets, tokens, keystores,
passwords or personal details. `.gitignore` blocks the usual files, and CI runs
`scripts/check-secrets.sh` before every build. Signing keys live in encrypted
GitHub Actions secrets; tokens (Phase 6) live in Android's encrypted storage on
the device only.

## Development

```bash
npm ci
npm run dev        # open the printed URL; works with mouse or touch
npm test
```

Ideas, design and testing by Kris. Built with Claude, an AI by Anthropic.
