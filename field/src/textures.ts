import { ClampToEdgeWrapping, RepeatWrapping, SRGBColorSpace, TextureLoader, type Texture } from 'three';
import type { GroundTextures } from './world/ground';
import { shared } from './world/uniforms';

/** A photograph could not be fetched. */
export class TextureError extends Error {}

/** Fetches every photograph the garden needs. The plants' own go straight into the shared uniforms. */
export async function loadTextures(anisotropy: number): Promise<{ sky: Texture; ground: GroundTextures }> {
  const loader = new TextureLoader().setPath(`${import.meta.env.BASE_URL}textures/`);
  const load = async (file: string, color: boolean, repeat: boolean): Promise<Texture> => {
    let texture: Texture;
    try {
      texture = await loader.loadAsync(file);
    } catch {
      throw new TextureError(`Could not load textures/${file}`);
    }
    if (color) texture.colorSpace = SRGBColorSpace;
    if (repeat) texture.wrapS = texture.wrapT = RepeatWrapping;
    if (file === 'sky.jpg') texture.wrapT = ClampToEdgeWrapping; // round the horizon, not over the top
    texture.anisotropy = anisotropy;
    return texture;
  };
  const [sky, leaf, leafNormal, petal, bark, barkNormal, path, pathNormal, soil, soilNormal, turf, turfNormal] =
    await Promise.all([
      load('sky.jpg', false, true),
      load('leaf.webp', true, false),
      load('leaf-normal.jpg', false, false),
      load('petal.jpg', false, false),
      load('bark.webp', true, true),
      load('bark-normal.jpg', false, true),
      load('path.webp', true, true),
      load('path-normal.jpg', false, true),
      load('soil.webp', true, true),
      load('soil-normal.jpg', false, true),
      load('turf.webp', true, true),
      load('turf-normal.jpg', false, true),
    ]);
  shared.uLeaf.value = leaf;
  shared.uLeafNormal.value = leafNormal;
  shared.uPetal.value = petal;
  shared.uBark.value = bark;
  shared.uBarkNormal.value = barkNormal;
  return { sky, ground: { path, pathNormal, soil, soilNormal, turf, turfNormal } };
}
