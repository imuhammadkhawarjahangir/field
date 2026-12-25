import { CanvasTexture, LinearMipmapLinearFilter, Mesh, PlaneGeometry, ShaderMaterial, Vector3, type PerspectiveCamera } from 'three';
import { DEVELOP_GLSL, HAZE_GLSL, OUTPUT_GLSL, UNIFORMS_GLSL } from '../shaders/common';
import { heightAt } from './terrain';
import { shaderSwitches, shared } from './uniforms';

const DISTANCE = 9.5;

/** The site's name standing among the roses, so the flowers overlap the letters. */
export class Title {
  readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly aspect: number;

  constructor(text: string, fontFamily: string) {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d')!;
    const font = `400 480px "${fontFamily}"`;
    context.font = font;
    const m = context.measureText(text);
    const pad = 16;
    canvas.width = Math.ceil(m.actualBoundingBoxLeft + m.actualBoundingBoxRight) + pad * 2;
    canvas.height = Math.ceil(m.actualBoundingBoxAscent + m.actualBoundingBoxDescent) + pad * 2;
    context.font = font;
    context.fillStyle = '#fff';
    context.fillText(text, pad + m.actualBoundingBoxLeft, pad + m.actualBoundingBoxAscent);
    this.aspect = canvas.width / canvas.height;
    const texture = new CanvasTexture(canvas);
    texture.minFilter = LinearMipmapLinearFilter;
    texture.anisotropy = 8;

    this.mesh = new Mesh(
      new PlaneGeometry(1, 1).translate(0, 0.5, 0),
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        defines: { ...shaderSwitches },
        uniforms: { ...shared, uMap: { value: texture }, uOpacity: { value: 1 } },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          varying vec3 vWorld;
          void main() {
            vUv = uv;
            vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
            gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          #include <common>
          ${UNIFORMS_GLSL}
          ${HAZE_GLSL}
          ${DEVELOP_GLSL}
          uniform sampler2D uMap;
          uniform float uOpacity;
          varying vec2 vUv;
          varying vec3 vWorld;
          void main() {
            float alpha = texture2D(uMap, vUv).a * uOpacity;
            if (alpha < 0.004) discard;
            vec3 color = mix(vec3(2.6, 1.9, 1.5), vec3(7.5, 6.9, 5.8), smoothstep(0.0, 0.4, vUv.y));
            gl_FragColor = vec4(applyHaze(color, vWorld), alpha);
            ${OUTPUT_GLSL}
          }
        `,
      }),
    );
  }

  /**
   * Stands the title in front of the camera, sized to suit the window. `aside`
   * moves it to the right, as a fraction of the width of the view.
   */
  place(camera: PerspectiveCamera, yaw: number, aside: number): void {
    const viewHeight = 2 * DISTANCE * Math.tan((camera.fov * Math.PI) / 360);
    const viewWidth = viewHeight * camera.aspect;
    const width = Math.min(viewWidth * 0.84, viewHeight * 0.92);
    const right = viewWidth * aside;
    const x = camera.position.x - Math.sin(yaw) * DISTANCE + Math.cos(yaw) * right;
    const z = camera.position.z - Math.cos(yaw) * DISTANCE - Math.sin(yaw) * right;
    this.mesh.position.set(x, heightAt(x, z) + 0.3, z);
    this.mesh.rotation.y = yaw;
    this.mesh.scale.set(width, width / this.aspect, 1);
  }

  /** Where the title appears in the window, in pixels. */
  frame(camera: PerspectiveCamera): { left: number; right: number; bottom: number } {
    camera.updateMatrixWorld();
    this.mesh.updateMatrixWorld();
    const corner = (x: number) => {
      const p = new Vector3(x, 0, 0).applyMatrix4(this.mesh.matrixWorld).project(camera);
      return { x: ((p.x + 1) / 2) * innerWidth, y: ((1 - p.y) / 2) * innerHeight };
    };
    const [left, right] = [corner(-0.5), corner(0.5)];
    return { left: left.x, right: right.x, bottom: Math.max(left.y, right.y) };
  }

  set opacity(value: number) {
    this.mesh.material.uniforms.uOpacity.value = value;
    this.mesh.visible = value > 0;
  }
}
