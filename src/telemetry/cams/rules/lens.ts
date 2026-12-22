/**
 * The helmet cam look: one small shader for the whole room, run once when a picture arrives, never per frame.
 * Without a graphics card the look stays off unless the viewer switches it on.
 */
const FRAGMENT = `precision mediump float; varying vec2 v; uniform sampler2D s; uniform vec2 px, fit; uniform float seed, glitch, dead;
float h(vec2 p){ p = fract(p * vec2(.1031, .1030) + seed); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.13); }
void main(){
  vec2 c = v * 2. - 1.; float r = dot(c, c) * .5; vec2 P = floor(v * px);
  vec2 q = c * mix(.9, 1., r); float row = floor(v.y * 17.), k = step(.62, h(vec2(row, 3.))) * glitch; q.x += k * (h(vec2(row, 9.)) - .5) * .22;
  vec2 a = q * r * (.0045 + .012 * glitch), z = (q * fit + 1.) * .5;
  vec3 o = vec3(texture2D(s, z + a).r, texture2D(s, z).g, texture2D(s, z - a).b);
  float l = dot(o, vec3(.3, .59, .11)); o = mix(vec3(l), o, .66); o = (o - .5) * 1.1 + .53; o += vec3(.028, .024, .075) * (1. - l);
  if (dead > .5) o = vec3(l * .62 + .03) * vec3(1.15, .5, .5);
  o += (h(P) - .5) * (.085 + .12 * dead + .16 * k);
  o *= 1. - .2 * step(1.5, mod(P.y, 3.)); o *= 1. - .8 * smoothstep(.42, 1.08, r); gl_FragColor = vec4(o, 1.);
}`;
const VERTEX = 'attribute vec2 a; varying vec2 v; void main(){ v = a * .5 + .5; v.y = 1. - v.y; gl_Position = vec4(a, 0., 1.); }';

export type Look = { effect: boolean; dead: boolean; glitch: boolean };
type Shader = { gl: WebGLRenderingContext; canvas: HTMLCanvasElement; at: Record<string, WebGLUniformLocation | null> };
let shader: Shader | null = null;

/** Some browsers hand out a context that the processor draws, without calling it slow. */
function drawnByProcessor(gl: WebGLRenderingContext): boolean {
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  return SOFTWARE.test(String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)));
}
export const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render|microsoft basic/i;

function build(soft: boolean): Shader | null {
  const canvas = document.createElement('canvas');
  canvas.width = 1280;
  canvas.height = 720;
  const gl = canvas.getContext('webgl', { failIfMajorPerformanceCaveat: !soft, alpha: false, antialias: false, depth: false, powerPreference: 'low-power' });
  if (!gl) return null;
  if (!soft && drawnByProcessor(gl)) return null;
  const program = gl.createProgram()!;
  for (const [kind, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const part = gl.createShader(kind)!;
    gl.shaderSource(part, text);
    gl.compileShader(part);
    gl.attachShader(program, part);
  }
  gl.bindAttribLocation(program, 0, 'a');
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  for (const [k, x] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, x);
  return { gl, canvas, at: Object.fromEntries(['px', 'fit', 'seed', 'glitch', 'dead'].map((n) => [n, gl.getUniformLocation(program, n)])) };
}

/** A graphics card does the drawing: then the look is on from the start. */
let card: boolean | undefined;
export function hasCard(): boolean {
  // Asked once: every try costs a graphics context.
  if (card === undefined) card = !!(shader ??= build(false));
  return card;
}

/** Draws one picture into a panel's canvas, cropped to fill it. */
export function drawCam(target: HTMLCanvasElement, picture: ImageBitmap, look: Look) {
  const { width: w, height: h } = target;
  const g = target.getContext('2d', { alpha: false });
  if (!g || !w || !h) return;
  const [box, own] = [w / h, picture.width / picture.height];
  const fit = box > own ? [1, own / box] : [box / own, 1];
  if (look.effect) shader ??= build(true);
  if (look.effect && shader && !shader.gl.isContextLost()) {
    const { gl, canvas, at } = shader;
    if (canvas.width < w || canvas.height < h) {
      canvas.width = Math.max(canvas.width, w);
      canvas.height = Math.max(canvas.height, h);
    }
    gl.viewport(0, canvas.height - h, w, h);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, picture);
    gl.uniform2f(at.px, w, h);
    gl.uniform2f(at.fit, fit[0], fit[1]);
    gl.uniform1f(at.seed, Math.random());
    gl.uniform1f(at.glitch, look.glitch ? 1 : 0);
    gl.uniform1f(at.dead, look.dead ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    g.drawImage(canvas, 0, 0, w, h, 0, 0, w, h);
    return;
  }
  const [cw, ch] = [picture.width * fit[0], picture.height * fit[1]];
  g.drawImage(picture, (picture.width - cw) / 2, (picture.height - ch) / 2, cw, ch, 0, 0, w, h);
}
