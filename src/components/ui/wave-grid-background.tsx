"use client";

import * as React from "react";
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { cn } from "@/lib/utils";

/**
 * Wave Grid Background
 * An interactive 40×40 grid of instanced cubes that ripple with fluid,
 * wave-like motion in response to the cursor (falling back to gentle
 * auto-generated ripples when idle). Built with Three.js + custom GLSL,
 * a mouse-trail displacement shader, and a vignette / RGB-shift post pass.
 *
 * Ported from the vanilla "3D Wave Grid" (Three.js) into a single,
 * self-contained, prop-driven React component.
 */

const MAX_TRAIL = 128;

const VIGNETTE_RGB_SHIFT_SHADER = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    shiftAmount: { value: 0.005 },
    vignetteRadius: { value: 0.3 },
    vignetteSoftness: { value: 0.3 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float shiftAmount;
    uniform float vignetteRadius;
    uniform float vignetteSoftness;
    varying vec2 vUv;

    void main() {
      vec2 center = vec2(0.5);
      float dist = distance(vUv, center);
      float horzQuadrant = sign(vUv.x - center.x);
      float vertQuadrant = sign(vUv.y - center.y);

      float vignetteFactor = smoothstep(vignetteRadius, vignetteRadius + vignetteSoftness, dist);
      float currentShift = shiftAmount * vignetteFactor;

      float r = texture2D(tDiffuse, vUv + vec2(currentShift * horzQuadrant, currentShift * vertQuadrant)).r;
      float g = texture2D(tDiffuse, vUv).g;
      float b = texture2D(tDiffuse, vUv - vec2(currentShift * horzQuadrant, currentShift * vertQuadrant)).b;

      float darken = 1.0 - vignetteFactor * 0.5;
      gl_FragColor = vec4(vec3(r, g, b) * darken, 1.0);
    }
  `,
};

// Injects the mouse-trail wave displacement into a standard material's vertex
// shader. Shared between the visible material and the depth material so the
// shadows follow the same deformation.
function overrideVertexShader(vertexShader: string): string {
  return vertexShader
    .replace(
      "#include <common>",
      /* glsl */ `#include <common>
      varying float vHeight;
      attribute vec2 aOffset;
      uniform sampler2D uTrailTexture;
      uniform int       uTrailCount;
      uniform float     uWaveSpeed;
      uniform float     uWaveFreq;
      uniform float     uWaveWidth;
      uniform float     uFadeTime;
      uniform float     uAmplitude;
      uniform float     uJitter;
      uniform float     uMaxHeight;

      vec2 hash2( vec2 p ) {
        p = vec2( dot( p, vec2( 127.1, 311.7 ) ), dot( p, vec2( 269.5, 183.3 ) ) );
        return fract( sin( p ) * 43758.5453123 ) - 0.5;
      }`,
    )
    .replace(
      "#include <begin_vertex>",
      /* glsl */ `#include <begin_vertex>

      vHeight = 0.0;

      if ( position.y > 0.0 ) {
        vec2 jitter  = hash2( aOffset ) * uJitter;
        vec2 worldXZ = aOffset + jitter;
        float waveHeight  = 0.0;
        float totalWeight = 0.0;

        for ( int i = 0; i < uTrailCount; i++ ) {
          vec4 td = texture2D( uTrailTexture, vec2( ( float(i) + 0.5 ) / 128.0, 0.5 ) );
          float dist      = length( worldXZ - td.rg );
          float wavefront = uWaveSpeed * td.b;
          float relDist   = dist - wavefront;

          float window = exp( -( relDist * relDist ) / ( uWaveWidth * uWaveWidth ) );
          float fade   = exp( -td.b / uFadeTime );
          float atten  = 1.0 / ( 1.0 + dist * 0.040 + dist * dist * 0.0010 );
          float weight = fade * window * atten * td.a;

          waveHeight  += weight * cos( uWaveFreq * relDist );
          totalWeight += weight;
        }

        waveHeight /= max( pow( totalWeight, 0.42 ), 1.0 );

        float displacement = clamp( waveHeight * uAmplitude, -uMaxHeight, uMaxHeight );
        transformed.y += displacement;
        vHeight = displacement;
      }`,
    );
}

export interface WaveGridBackgroundProps {
  /** Content rendered on top of the animated background. */
  children?: React.ReactNode;
  /** Extra classes for the wrapper element. */
  className?: string;
  /** Grid resolution (N×N cubes). Defaults to 52. */
  gridSize?: number;
  /** Base cube color / scene tint. Defaults to website paper #F2EFE9. */
  colorBase?: string;
  /** Accent color for wave ripple peaks (used sparingly). Defaults to burgundy #7A1F1D. */
  colorHigh?: string;
  /** Highlight color for elevated wave cells. Defaults to bone #E5DFD5. */
  colorHighlight?: string;
  /** Subtle shadow / depth color for crevices and wave troughs. Defaults to #D8CFC4. */
  colorShadow?: string;
  /** Peak displacement multiplier. Defaults to 0.64. */
  waveAmplitude?: number;
  /** Wavefront expansion speed (world units/sec). Defaults to 4.8. */
  waveSpeed?: number;
  /** Spatial oscillation frequency. Defaults to 0.95. */
  waveFrequency?: number;
  /** Gaussian half-width of the wave ring. Defaults to 5.0. */
  waveWidth?: number;
  /** Hard clamp on displacement height. Defaults to 0.68. */
  waveMaxHeight?: number;
  /** Per-cube positional jitter. Defaults to 0.015. */
  waveJitter?: number;
  /** Emit gentle random ripples while the cursor is idle. Defaults to true. */
  autoAnimate?: boolean;
  /** Apply the vignette + RGB-shift post-processing pass. Defaults to false. */
  vignette?: boolean;
}

export function WaveGridBackground({
  children,
  className,
  gridSize = 52,
  colorBase = "#F2EFE9",
  colorHigh = "#7A1F1D",
  colorHighlight = "#E5DFD5",
  colorShadow = "#D8CFC4",
  waveAmplitude = 0.64,
  waveSpeed = 4.8,
  waveFrequency = 0.95,
  waveWidth = 5.0,
  waveMaxHeight = 0.68,
  waveJitter = 0.015,
  autoAnimate = true,
  vignette = false,
}: WaveGridBackgroundProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [hasWebGL, setHasWebGL] = React.useState(true);

  // Keep the latest prop values available to the (once-created) scene without
  // tearing it down on every change.
  const propsRef = useRef({
    colorBase,
    colorHigh,
    colorHighlight,
    colorShadow,
    waveAmplitude,
    waveSpeed,
    waveFrequency,
    waveWidth,
    waveMaxHeight,
    waveJitter,
    autoAnimate,
  });
  useEffect(() => {
    propsRef.current = {
      colorBase,
      colorHigh,
      colorHighlight,
      colorShadow,
      waveAmplitude,
      waveSpeed,
      waveFrequency,
      waveWidth,
      waveMaxHeight,
      waveJitter,
      autoAnimate,
    };
  });

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const cubeWidth = 0.8;
    const cubeHeight = 3;
    const gap = 0.012;
    const bounds = gridSize * (cubeWidth + gap);

    // ── Reduced motion check ───────────────────────────────────────────────
    const isReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (isReducedMotion) {
      propsRef.current.autoAnimate = false;
    }

    // ── Sizes ────────────────────────────────────────────────────────────────
    const getSize = () => ({
      width: container.clientWidth || 1,
      height: container.clientHeight || 1,
      pixelRatio: Math.min(window.devicePixelRatio, 2),
    });
    let size = getSize();

    // ── Scene ────────────────────────────────────────────────────────────────
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(colorBase);

    // ── Camera (mouse-driven orbit) ────────────────────────────────────────
    const alphaRange = Math.PI * 0.03;
    const betaRange = Math.PI * 0.05;
    const mouse = new THREE.Vector2(0, 0);
    const lerpedMouse = new THREE.Vector2(0, 0);

    const camera = new THREE.PerspectiveCamera(40, size.width / size.height, 0.1, 500);
    let cameraRadius = 12;
    const fitCamera = () => {
      const verticalHalfFov = THREE.MathUtils.degToRad(camera.fov) / 2;
      const horizontalHalfFov = Math.atan(Math.tan(verticalHalfFov) * camera.aspect);
      const halfBounds = bounds / 2;
      // This is a background: cover the rectangular canvas with square cubes
      // instead of showing the entire square grid with empty side bands.
      cameraRadius = Math.min(
        halfBounds / Math.tan(verticalHalfFov),
        halfBounds / Math.tan(horizontalHalfFov),
      ) * 0.9 + cubeHeight * 0.5;
    };
    const positionCamera = (mx: number, my: number) => {
      const alpha = my * alphaRange;
      const beta = mx * betaRange;
      camera.position.set(
        -cameraRadius * Math.cos(alpha) * Math.sin(beta),
        cameraRadius * Math.cos(alpha) * Math.cos(beta),
        cameraRadius * Math.sin(alpha),
      );
      camera.up.set(0, 0, -1);
      camera.lookAt(0, 0, 0);
    };
    fitCamera();
    positionCamera(0, 0);
    scene.add(camera);

    // ── Lighting (calibrated to match Clio's #F2EFE9 paper palette) ───────────
    // Neutral ambient light scaled with PI to preserve exact sRGB albedo calibration in Three.js
    const ambientLight = new THREE.AmbientLight(0xffffff, Math.PI * 0.92);
    scene.add(ambientLight);

    // Gentle key light from above provides subtle top-face volume and dimensional relief
    const keyLight = new THREE.DirectionalLight("#FAF7F2", Math.PI * 0.10);
    keyLight.position.set(-15, 30, 15);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.radius = 6;
    keyLight.shadow.camera.near = 0.1;
    keyLight.shadow.camera.far = 70;
    const shadowBound = bounds * 0.55;
    keyLight.shadow.camera.left = -shadowBound;
    keyLight.shadow.camera.right = shadowBound;
    keyLight.shadow.camera.top = shadowBound;
    keyLight.shadow.camera.bottom = -shadowBound;
    keyLight.shadow.bias = 0.001;
    scene.add(keyLight);

    // Warm bone fill light softens opposite faces
    const fillLight = new THREE.DirectionalLight("#F2EFE9", Math.PI * 0.04);
    fillLight.position.set(15, 20, -15);
    scene.add(fillLight);

    // ── Mouse trail (world-space ripple sources) ───────────────────────────
    const trailData = new Float32Array(MAX_TRAIL * 4);
    const trailTexture = new THREE.DataTexture(
      trailData,
      MAX_TRAIL,
      1,
      THREE.RGBAFormat,
      THREE.FloatType,
    );
    trailTexture.needsUpdate = true;

    const trailUniforms = {
      uTrailTexture: { value: trailTexture },
      uTrailCount: { value: 0 },
      uFadeTime: { value: 4.2 },
      uWaveSpeed: { value: waveSpeed },
      uWaveFreq: { value: waveFrequency },
      uWaveWidth: { value: waveWidth },
      uAmplitude: { value: isReducedMotion ? 0.0 : waveAmplitude },
      uJitter: { value: isReducedMotion ? 0.0 : waveJitter },
      uMaxHeight: { value: isReducedMotion ? 0.0 : waveMaxHeight },
    };
    const colorUniforms = {
      uColorBase: { value: new THREE.Color(colorBase) },
      uColorHighlight: { value: new THREE.Color(colorHighlight) },
      uColorShadow: { value: new THREE.Color(colorShadow) },
      uColorAccent: { value: new THREE.Color(colorHigh) },
    };

    const trail: { x: number; z: number; age: number; distDelta: number }[] = [];
    let lastPoint: { x: number; z: number } | null = null;
    let timeSinceLastMove = 3.0;
    let randomPointTimer = 1.0;
    let placingRandom = true;
    const fadeTime = 4.2;
    const trailSpacing = 0.1;

    const rayPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(bounds, bounds),
      new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, visible: false }),
    );
    rayPlane.rotation.x = -Math.PI / 2;
    rayPlane.updateMatrixWorld(true);

    const raycaster = new THREE.Raycaster();
    const pointerNDC = new THREE.Vector2();
    const onPointerMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      pointerNDC.set(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1,
      );
      mouse.copy(pointerNDC);
      raycaster.setFromCamera(pointerNDC, camera);
      const hits = raycaster.intersectObject(rayPlane);
      if (hits.length === 0) return;
      const { x, z } = hits[0].point;

      let distDelta = 0;
      if (lastPoint) {
        const dx = x - lastPoint.x;
        const dz = z - lastPoint.z;
        distDelta = Math.sqrt(dx * dx + dz * dz);
        if (distDelta < trailSpacing) return;
      }
      // Gentle normalization to ensure smooth, non-blocky ripple propagation
      const smoothedDelta = Math.min(Math.max(distDelta * 0.75, 0.35), 1.0);
      if (trail.length >= MAX_TRAIL) trail.shift();
      trail.push({ x, z, age: 0, distDelta: smoothedDelta });
      lastPoint = { x, z };
      timeSinceLastMove = 0;
      placingRandom = false;
      randomPointTimer = 0;
    };
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerdown", onPointerMove);
    const onPointerLeave = () => {
      mouse.set(0, 0);
      lastPoint = null;
    };
    canvas.addEventListener("pointerleave", onPointerLeave);

    const addRandomPoint = () => {
      const x = (Math.random() * 0.44 - 0.22) * bounds;
      const z = (Math.random() * 0.44 - 0.22) * bounds;
      const distDelta = 0.55 + Math.random() * 0.2;
      if (trail.length >= MAX_TRAIL) trail.shift();
      trail.push({ x, z, age: 0, distDelta });
    };

    // Immediately seed initial gentle waves so the grid is actively alive from frame 1
    if (propsRef.current.autoAnimate && !isReducedMotion) {
      addRandomPoint();
      addRandomPoint();
    }

    const updateTrail = (delta: number) => {
      const expiry = fadeTime * 4;
      for (let i = trail.length - 1; i >= 0; i--) {
        trail[i].age += delta;
        if (trail[i].age > expiry) trail.splice(i, 1);
      }

      timeSinceLastMove += delta;
      if (timeSinceLastMove >= 2.0 && !placingRandom && propsRef.current.autoAnimate) {
        placingRandom = true;
        randomPointTimer = 0;
      }
      if (placingRandom && propsRef.current.autoAnimate) {
        randomPointTimer += delta;
        if (randomPointTimer >= 2.0) {
          addRandomPoint();
          randomPointTimer = 0;
        }
      }

      const count = Math.min(trail.length, MAX_TRAIL);
      if (count > 0 || trailUniforms.uTrailCount.value > 0) {
        for (let i = 0; i < count; i++) {
          const ti = i * 4;
          trailData[ti] = trail[i].x;
          trailData[ti + 1] = trail[i].z;
          trailData[ti + 2] = trail[i].age;
          trailData[ti + 3] = trail[i].distDelta;
        }
        trailTexture.needsUpdate = true;
        trailUniforms.uTrailCount.value = count;
      }
    };

    // ── Grid (instanced cubes with wave shader) ────────────────────────────
    const count = gridSize * gridSize;
    const geometry = new THREE.BoxGeometry(cubeWidth, cubeHeight, cubeWidth);
    const offsetAttribute = new THREE.InstancedBufferAttribute(new Float32Array(count * 2), 2);
    geometry.setAttribute("aOffset", offsetAttribute);

    const material = new THREE.MeshPhongMaterial({
      color: 0xffffff,
      specular: new THREE.Color(0x000000),
      shininess: 0,
      flatShading: false,
    });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, trailUniforms, colorUniforms);
      shader.vertexShader = overrideVertexShader(shader.vertexShader);
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>
          varying float vHeight;
          uniform vec3  uColorBase;
          uniform vec3  uColorHighlight;
          uniform vec3  uColorShadow;
          uniform vec3  uColorAccent;
          uniform float uMaxHeight;`,
        )
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
          float normH = clamp( vHeight / max(uMaxHeight, 0.0001), -1.0, 1.0 );
          vec3 cellColor = uColorBase;

          if ( normH >= 0.0 ) {
            // Rising wave crest: smooth transition from warm ivory (#F2EFE9) to bone highlight (#E5DFD5)
            float t = smoothstep( 0.0, 1.0, normH );
            cellColor = mix( uColorBase, uColorHighlight, t * 0.65 );

            // Restrained burgundy tint on wave peaks, used very sparingly (max 8% tint)
            float accentWeight = smoothstep( 0.25, 0.95, normH ) * 0.08;
            cellColor = mix( cellColor, uColorAccent, accentWeight );
          } else {
            // Wave trough: gentle warm shadow depth (#D8CFC4)
            float tNeg = smoothstep( 0.0, 1.0, -normH );
            cellColor = mix( uColorBase, uColorShadow, tNeg * 0.45 );
          }

          diffuseColor.rgb = cellColor;`,
        );
    };

    const depthMaterial = new THREE.MeshDepthMaterial();
    depthMaterial.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, trailUniforms);
      shader.vertexShader = overrideVertexShader(shader.vertexShader);
    };

    const instancedMesh = new THREE.InstancedMesh(geometry, material, count);
    instancedMesh.customDepthMaterial = depthMaterial;
    instancedMesh.castShadow = true;
    instancedMesh.receiveShadow = true;
    scene.add(instancedMesh);

    const dummy = new THREE.Object3D();
    const spacing = cubeWidth + gap;
    const offset = ((gridSize - 1) * spacing) / 2;
    for (let i = 0; i < gridSize; i++) {
      for (let j = 0; j < gridSize; j++) {
        const index = i * gridSize + j;
        const x = i * spacing - offset;
        const z = j * spacing - offset;
        dummy.position.set(x, 0, z);
        dummy.updateMatrix();
        instancedMesh.setMatrixAt(index, dummy.matrix);
        offsetAttribute.setXY(index, x, z);
      }
    }
    instancedMesh.instanceMatrix.needsUpdate = true;
    offsetAttribute.needsUpdate = true;

    // ── Renderer + post-processing ─────────────────────────────────────────
    let renderer: THREE.WebGLRenderer;
    let composer: EffectComposer | null = null;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
      renderer.toneMapping = THREE.LinearToneMapping;
      renderer.toneMappingExposure = 1.0;
      renderer.shadowMap.enabled = false;
      renderer.setClearColor(colorBase, 1);
      renderer.setSize(size.width, size.height);
      renderer.setPixelRatio(size.pixelRatio);

      if (vignette) {
        composer = new EffectComposer(renderer);
        composer.addPass(new RenderPass(scene, camera));
        const vignettePass = new ShaderPass(VIGNETTE_RGB_SHIFT_SHADER);
        composer.addPass(vignettePass);
        composer.addPass(new OutputPass());
        composer.setSize(size.width, size.height);
        composer.setPixelRatio(size.pixelRatio);
      }
    } catch (err) {
      console.warn("WaveGridBackground: WebGL initialization failed, activating graceful fallback:", err);
      requestAnimationFrame(() => {
        setHasWebGL(false);
      });
      return;
    }

    // ── Resize ──────────────────────────────────────────────────────────────
    const applySize = () => {
      size = getSize();
      camera.aspect = size.width / size.height;
      camera.updateProjectionMatrix();
      fitCamera();
      positionCamera(lerpedMouse.x, lerpedMouse.y);
      renderer.setSize(size.width, size.height);
      renderer.setPixelRatio(size.pixelRatio);
      if (composer) {
        composer.setSize(size.width, size.height);
        composer.setPixelRatio(size.pixelRatio);
      }
    };
    const resizeObserver = new ResizeObserver(applySize);
    resizeObserver.observe(container);
    window.addEventListener("resize", applySize);

    // ── Animation loop (pauses automatically when scrolled out of view) ────
    const clock = new THREE.Clock();
    let isVisible = true;
    const renderFrame = () => {
      const delta = Math.min(clock.getDelta(), 0.05);
      const p = propsRef.current;

      // Reflect live prop changes into the shader uniforms.
      trailUniforms.uWaveSpeed.value = p.waveSpeed;
      trailUniforms.uWaveFreq.value = p.waveFrequency;
      trailUniforms.uWaveWidth.value = p.waveWidth;
      trailUniforms.uAmplitude.value = p.waveAmplitude;
      trailUniforms.uJitter.value = p.waveJitter;
      trailUniforms.uMaxHeight.value = p.waveMaxHeight;
      colorUniforms.uColorBase.value.set(p.colorBase);
      colorUniforms.uColorHighlight.value.set(p.colorHighlight);
      colorUniforms.uColorShadow.value.set(p.colorShadow);
      colorUniforms.uColorAccent.value.set(p.colorHigh);
      scene.background = new THREE.Color(p.colorBase);

      updateTrail(delta);
      lerpedMouse.x += (mouse.x - lerpedMouse.x) * 0.04;
      lerpedMouse.y += (mouse.y - lerpedMouse.y) * 0.04;
      positionCamera(lerpedMouse.x, lerpedMouse.y);
      if (composer) {
        composer.render();
      } else {
        renderer.render(scene, camera);
      }
    };

    let intersectionObserver: IntersectionObserver | null = null;
    if (!isReducedMotion) {
      renderer.setAnimationLoop(renderFrame);
      if (typeof IntersectionObserver !== "undefined") {
        intersectionObserver = new IntersectionObserver(
          (entries) => {
            const visible = entries[0]?.isIntersecting ?? true;
            if (visible !== isVisible) {
              isVisible = visible;
              if (visible) {
                clock.getDelta();
                renderer.setAnimationLoop(renderFrame);
              } else {
                renderer.setAnimationLoop(null);
              }
            }
          },
          { threshold: 0 }
        );
        intersectionObserver.observe(container);
      }
    } else {
      // Render single static frame for reduced motion preference
      if (composer) {
        composer.render();
      } else {
        renderer.render(scene, camera);
      }
    }

    // ── Cleanup ──────────────────────────────────────────────────────────────
    return () => {
      intersectionObserver?.disconnect();
      if (renderer) {
        renderer.setAnimationLoop(null);
        renderer.dispose();
      }
      if (composer) {
        composer.dispose();
      }
      window.removeEventListener("resize", applySize);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerdown", onPointerMove);
      canvas.removeEventListener("pointerleave", onPointerLeave);
      resizeObserver.disconnect();

      geometry.dispose();
      material.dispose();
      depthMaterial.dispose();
      rayPlane.geometry.dispose();
      (rayPlane.material as THREE.Material).dispose();
      trailTexture.dispose();
    };
    // Scene is built once; live values flow through propsRef. Rebuild only when
    // structural inputs change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gridSize, vignette]);

  return (
    <div ref={containerRef} className={cn("relative h-full w-full overflow-hidden", className)}>
      {hasWebGL ? (
        <canvas
          ref={canvasRef}
          className="block h-full w-full pointer-events-auto"
          tabIndex={-1}
          aria-hidden="true"
        />
      ) : (
        <div
          className="absolute inset-0 bg-[#F2EFE9] bg-[radial-gradient(#7A1F1D_1px,transparent_1px)] [background-size:24px_24px] opacity-30"
          aria-hidden="true"
        />
      )}
      {children != null && (
        <div className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-center">
          {children}
        </div>
      )}
    </div>
  );
}

export default WaveGridBackground;
