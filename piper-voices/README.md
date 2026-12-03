# Piper voice models

Each voice has an ONNX model and a Piper JSON configuration. Keep the two files together and keep their filenames unchanged.

| Voice | Model and configuration basename |
|---|---|
| Homer | `en_US-HomerSimpson-medium` |
| Bender | `en_US-bender-medium` |
| HAL 9000 | `en_US-hal_6409-medium` |
| Jarvis | `en_GB-jarvis-medium` |
| Rick | `en_US-RickSanchez-medium` |
| Santa Claus | `en_US-santa_clause-medium` |

Copy the selected pair into your Piper service's voice data directory. Assign the voice to a Home Assistant Assist pipeline, then select that pipeline in **Settings → Assist Profile**. **Home Assistant default** can also offer a Piper override for voices exposed by the preferred pipeline. These files are optional and sit outside the Home Assistant integration ZIP.

Download the Santa Claus [ONNX model](en_US-santa_clause-medium.onnx) and [Piper configuration](en_US-santa_clause-medium.onnx.json) together. The other voice models and configurations listed above are kept in the project’s local Piper data directory.

## System prompts

Piper supplies the voice. Copy one prompt into the instructions for your Home Assistant conversation agent to set the assistant’s personality.

- [Homer Simpson](personality-prompts/homer.txt)
- [Bender](personality-prompts/bender.txt)
- [HAL 9000](personality-prompts/hal-9000.txt)
- [J.A.R.V.I.S.](personality-prompts/jarvis.txt)
- [Rick Sanchez](personality-prompts/rick.txt)
- [Butler Neon](personality-prompts/butler-neon.txt)
- [Holographic Interface](personality-prompts/holographic-interface.txt)
- [Companion](personality-prompts/companion.txt)
- [Butler](personality-prompts/butler.txt)
- [Biofects Aurora](personality-prompts/biofects-aurora.txt)
