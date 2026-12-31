# Ground detail layers

The greyscale grain layers the Zürich PoC lays over its ground up close (#2446). Each file is derived from the colour
map of one PBR set of [ambientCG](https://ambientcg.com) by Lennart Demes, published under
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) (checked on each set's page, 2026-12-31): the 1K-JPG colour
map, turned into brightness over its own mean, levelled over large patches and saved as a 1024 x 1024 greyscale WebP by
`poc/webgpu-zuerich/tools/ground_detail_textures.py`. No colour, normal or displacement map of the sets is shipped. The
derived files are released under CC0 1.0 as well.

| file | used for | set | source | licence |
|---|---|---|---|---|
| `asphalt.webp` | asphalt | Asphalt031 | https://ambientcg.com/a/Asphalt031 | CC0 1.0 |
| `granite.webp` | setts, kerb stones | Asphalt023S | https://ambientcg.com/a/Asphalt023S | CC0 1.0 |
| `concrete.webp` | paving blocks, sidewalk slabs | Concrete034 | https://ambientcg.com/a/Concrete034 | CC0 1.0 |
| `gravel.webp` | gravel | Gravel043 | https://ambientcg.com/a/Gravel043 | CC0 1.0 |
| `grass.webp` | grass | Grass004 | https://ambientcg.com/a/Grass004 | CC0 1.0 |
| `soil.webp` | soil | Ground054 | https://ambientcg.com/a/Ground054 | CC0 1.0 |
