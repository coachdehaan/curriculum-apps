# Third-party notices

## Temporary human face asset

The temporary character is Daniel from the Avatar Studio GLB collection:
[models/daniel_formal.glb](https://github.com/memoriesrohit/avatar-studio/tree/2fd9ec82fbe1613d40ae38aadcca3f410725f740/models)
served from the pinned source commit
[2fd9ec82fbe1613d40ae38aadcca3f410725f740](https://github.com/memoriesrohit/avatar-studio/commit/2fd9ec82fbe1613d40ae38aadcca3f410725f740).
The project identifies these characters as derived from the Microsoft Rocketbox Avatar Library and licensed under MIT. This is a generic digital character, not Mr. D's likeness. Replace the configured asset when owner-authorized Mr. Vox art is ready.

MIT License

Copyright (c) 2020 Microsoft

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Three.js

Three.js 0.170.0 is bundled under public/vendor/three/ for local browser loading. The upstream MIT license is retained at public/vendor/three/LICENSE. The glTF loader import was adjusted to reference that local module.

## LiveKit JavaScript client

`livekit-client` 2.26.3 is pinned in `package.json` and `pnpm-lock.yaml`; its UMD browser build is bundled at `public/vendor/livekit-client.umd.js` for LiveAvatar LITE video-room access. The package is licensed under Apache-2.0. The complete license text is retained at `public/vendor/LICENSE.livekit-client.txt`. The SDK is loaded only when the owner selects and starts the LiveAvatar renderer.
