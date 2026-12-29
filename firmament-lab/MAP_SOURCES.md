# Firmament Lab map data and geometry

## Geographic mode (north-polar azimuthal equidistant)
- Source: NASA Earth Observatory, Blue Marble: Next Generation with Topography and Bathymetry — July 2004, cloud-free 5,400 × 2,700 JPEG (Visible Earth record 73751).
- Original: https://eoimages.gsfc.nasa.gov/images/imagerecords/73000/73751/world.topo.bathy.200407.3x5400x2700.jpg
- Documentation: https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-topography-bathymetry/
- Source asset obtained from https://github.com/rance1230/earth-wind-globe/tree/main/public/assets/earth; copied byte-for-byte, Git blob daf31e25829db63169b9dcbda716cf5baa89c946.
- Credit NASA Earth Observatory. NASA imagery is generally public domain; no NASA endorsement implied.
- Elevation: NOAA NCEI ETOPO1 Ice Surface, via the above repository's 720 × 360 block-mean land-only normalized elevation PNG. Ocean/negative elevation clamped to 0; elevations capped at 6,000 m. Original Git blob 11e7e081b56841ec1c7bc9894d12d4cd6e42d643. https://www.ngdc.noaa.gov/mgg/global/relief/ETOPO1/tiled/
- Mapping: spherical north-polar AE, mean radius 6,371.0088 km. Given geographic latitude φ and longitude λ (radians), r = R(π/2 − φ), x = r sin λ, y = r cos λ. Equator radius 10,007.557 km and antipode boundary radius 20,015.114 km. Inverse-resampled from geographic raster in the browser, bilinear interpolation. The antipode is spread around the rim; Antarctica is increasingly distorted. https://pubs.usgs.gov/gip/70047422/report.pdf
- Mountain names are approximate representative geographic positions of ranges; the NASA map contains data-based shaded terrain. Elevations at the observer are coarse estimates rather than precise site surveys.

## Earlier reference modes
The original supplied 771 × 711 image and the generated artistic terrain remain intact in the app. This geometry has a 10,000 km reference line, a pole offset about 2,085 km from the disc center, a roughly 7,950 km drawn equator ring radius, and about 11,921 km outer radius. It is not georeferenced. The model source uses the marked geographic pole in either mode.

All celestial mechanisms in Firmament Lab are illustrative hypotheses; the geographic projection is not evidence for physical flatness. No observational ephemeris is yet applied to the celestial animation.
