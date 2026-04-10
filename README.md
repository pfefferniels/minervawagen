# Minervawagen

A web-based organ roll editor for the Minerva wagon (*Triumphwagen*) from the Kunstkammer Wien. The instrument has 12 note tracks controlling 24 pipes (12 Holzpfeifen + 12 Zinnpfeifen, switched together via register stops), tuned from fis'' to cis''''.

Based on the description in: Ernst Kowar, "Zur Musik des Triumphwagens Kaiser Maximilians I.", *Studien zur Musikwissenschaft* 56 (2014), pp. 103-121.

## Features

- Piano roll editor with the historically accurate 12-note pipe configuration
- Real audio samples with seamless looping (pitch-shifted from two master recordings)
- Click timeline to seek, Space to play/stop
- Touch support for tablets and phones
- JSON import/export of compositions

## Development

```
npm install
npm run dev
```

## Deployment

Deployed to GitHub Pages via the `gh-pages` branch. To build and deploy:

```
npm run build
npx gh-pages -d dist
```
