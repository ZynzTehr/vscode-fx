# Record VS Code FX with Motion Lab

Motion Lab is a fictional TypeScript workspace for recording VS Code desktop.
Its preview task prints labelled synthetic output. It does not install packages,
contact a server or measure build performance.

## Prepare a separate profile

```sh
npm run package
npm run demo:open
```

Use `npm run demo:prepare` to prepare the profile without opening a window.
The script copies the local build into a temporary profile, links selected
installed extensions and opens only the demo files. It does not copy personal
settings, accounts, shell history or recent projects.

The December 14, 2026 captures used VS Code 1.150.0 on macOS, VS Code FX 1.10.2,
Night Hacker, Catppuccin Icons (Mocha) and Fluent Icons. The profile can also
link Custom CSS and JS Loader if installed. The recording used the built-in
method with no helper. If you change themes or icons, update the captions.

### Check the active effects

A separate profile shares the desktop app's workbench. The
[capture settings](capture-settings.json) keep FX auto-install off so opening
the demo does not replace effects in your everyday windows. Opening the profile
alone does not apply its generated effects to an existing workbench.

For the recorded session, the extension generated `fx.css` and `fx.js` in the
demo profile. Those files were loaded only in the demo window, with the older
FX stylesheet disabled there. The renderer matched the production build.
For a manual recording, use a separate VS Code installation with the demo
profile and run **VS Code FX: Install / Reload Effects** there if needed.
Check the FX status bar tooltip for the version and confirm the effects
visually after reloading.

- Look for gradient syntax, cyan active-line glow, violet bottom tab accents
  and ambient pane borders. Gradient text and typing particles are opt-in.
- Set animation speed to **slow** in FX. Keep playback at the recorded speed.
- Use the DOM terminal renderer for gradient text. The profile sets
  `terminal.integrated.gpuAcceleration` to `off`.

## Frame the window

Use a 1440 × 900 window at zoom level 1 with the Explorer about one quarter of
the window width. Expand `src` and `styles`. Start with `app.ts`, `theme.ts` and
`workspace.css` open. Keep the terminal hidden for the workspace screenshot.

Capture only the Motion Lab window. Review the stills and sample the recording
before exporting. Check for personal files, paths, shell prompts, credentials,
notifications, tooltips and transient overlays. Never add glow, simulated UI
or interpolated motion during editing.

## Record one continuous take

| Time | Action | Inline clip |
| --- | --- | --- |
| 0–6 s | Start on the features array in `app.ts`. Hover and switch to `theme.ts`, click the easing value, expand `components` and open `GlowButton.tsx`. | `explorer-tabs.gif` |
| 6–13 s | Hide Explorer. Move the component into a group on the right of `theme.ts`. Focus each editor, return the component to its original group and show Explorer. | `splits.gif` |
| 13–21 s | Switch to `app.ts`, move between the accent and features lines, add `'cursor trails'` to the array, then undo the demo edit. | `typing.gif` |
| 21–26 s | Focus the button declaration. Run **Tasks: Run Task → Motion Lab: terminal preview** and focus the terminal. Leave room for every line, including the demo label. | `terminal-output.gif` |

For `workspace.png`, select the features line with the component folder open.
For `terminal.png`, wait for the final message and task check mark. The compact
terminal in `static/hero.jpg` uses a 14 px font and 1.12 line height. The other
gallery stills show the cursor in motion and the two editors side by side.

## Export and review

The [current showcase](../static/demos/README.md) uses 2400 × 1500 PNGs and a
silent 1920 × 1200 H.264 MP4 at 30 fps. The four GIFs are 1200 px wide at
20 fps. The typing and terminal loops crop to the relevant part of the window.
Keep the clips under 5 MB each and check the first and last frames of each loop.

For example, convert a trimmed recording with FFmpeg using a shared palette
to keep the dark background steady.

```sh
ffmpeg -i input.mov -filter_complex \
  "[0:v]fps=20,scale=1200:-2:flags=lanczos,split[a][b];\
   [a]palettegen[p];\
   [b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle" \
  -loop 0 explorer-tabs.gif
```

Keep raw captures outside the repository. Place reviewed exports in
`static/demos/`, update the asset list and check the root README links.
Use inline PNGs and GIFs and link to the MP4 separately.
