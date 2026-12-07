import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { UrbanSurfacePbrMaps } from './pbrMaterials';
import {
  BIKE_LANE_CORRIDORS,
  CITY_BUILDING_SPECS,
  FORTIFIED_TRAINING_BASE,
  TRAFFIC_SIGNAL_INTERSECTIONS,
  getTrafficSignalPhaseAtTime,
} from './rules';

export interface OpenWorldCityRig {
  group: THREE.Group;
  update: (timeSec: number, isTwilightOrNight: boolean) => void;
}

function makeCanvasTex(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  if (repeatX !== 1 || repeatY !== 1) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
  }
  tex.anisotropy = 8;
  return tex;
}

function createArabicSignMaterial(
  w: number,
  h: number,
  bgHex: string,
  accentHex: string,
  titleAr: string,
  subtitleEn: string,
  emissiveIntensity = 0.88,
  emblem?: 'crescent' | 'logo_red' | 'emirates' | 'parking',
): THREE.MeshStandardMaterial {
  const tex = makeCanvasTex(w, h, (ctx, cw, ch) => {
    const grad = ctx.createLinearGradient(0, 0, cw, ch);
    grad.addColorStop(0, bgHex);
    grad.addColorStop(1, '#081224');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, cw, ch);

    ctx.strokeStyle = accentHex;
    ctx.lineWidth = Math.max(4, ch * 0.035);
    ctx.strokeRect(6, 6, cw - 12, ch - 12);

    if (emblem === 'crescent') {
      const cx = cw * 0.5;
      const cy = ch * 0.3;
      const r = ch * 0.17;
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = bgHex;
      ctx.beginPath();
      ctx.arc(cx + r * 0.36, cy - r * 0.14, r * 0.78, 0, Math.PI * 2);
      ctx.fill();
    } else if (emblem === 'emirates') {
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(cw * 0.08, ch * 0.2, ch * 0.45, ch * 0.58);
      ctx.fillStyle = '#ffffff';
      ctx.font = `bold ${Math.round(ch * 0.28)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('E', cw * 0.08 + ch * 0.225, ch * 0.49);
    } else if (emblem === 'logo_red') {
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = Math.max(5, ch * 0.05);
      ctx.beginPath();
      ctx.moveTo(cw * 0.12, ch * 0.35);
      ctx.quadraticCurveTo(cw * 0.22, ch * 0.08, cw * 0.34, ch * 0.34);
      ctx.stroke();
    } else if (emblem === 'parking') {
      ctx.fillStyle = '#16a34a';
      ctx.beginPath();
      ctx.roundRect(cw * 0.07, ch * 0.18, ch * 0.64, ch * 0.64, 14);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 ${Math.round(ch * 0.46)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('P', cw * 0.07 + ch * 0.32, ch * 0.52);
    }

    const shiftRight = emblem === 'emirates' || emblem === 'parking' ? cw * 0.12 : 0;
    const textY = emblem === 'crescent' ? ch * 0.63 : ch * 0.44;
    ctx.fillStyle = '#f8fafc';
    ctx.font = `bold ${Math.round(ch * (emblem === 'crescent' ? 0.18 : 0.28))}px "Cairo", "Tajawal", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(titleAr, cw * 0.5 + shiftRight, textY);

    ctx.fillStyle = accentHex;
    ctx.font = `bold ${Math.round(ch * (emblem === 'crescent' ? 0.12 : 0.17))}px system-ui, sans-serif`;
    ctx.fillText(subtitleEn, cw * 0.5 + shiftRight, textY + ch * (emblem === 'crescent' ? 0.2 : 0.26));
  });

  return new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: tex,
    emissive: 0xffffff,
    emissiveMap: tex,
    emissiveIntensity,
    roughness: 0.25,
    metalness: 0.12,
  });
}

export function buildOpenWorldCityBundle(urbanPbr: UrbanSurfacePbrMaps): OpenWorldCityRig {
  const group = new THREE.Group();
  const dummy = new THREE.Object3D();

  // Shared materials calibrated for realistic twilight/day PBR look
  const stonePlazaTex = makeCanvasTex(
    512,
    512,
    (ctx, w, h) => {
      ctx.fillStyle = '#b9b2a4';
      ctx.fillRect(0, 0, w, h);
      const step = 64;
      for (let y = 0; y < h; y += step) {
        for (let x = 0; x < w; x += step) {
          const alt = ((x / step + y / step) % 2) === 0;
          ctx.fillStyle = alt ? '#cec7b8' : '#a8a296';
          ctx.fillRect(x + 2, y + 2, step - 4, step - 4);
          ctx.fillStyle = 'rgba(255,255,255,0.06)';
          ctx.fillRect(x + 4, y + 4, step - 8, 6);
        }
      }
      ctx.strokeStyle = 'rgba(55,50,42,0.45)';
      ctx.lineWidth = 3;
      for (let i = 0; i <= w; i += step) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i, h);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, i);
        ctx.lineTo(w, i);
        ctx.stroke();
      }
    },
    6,
    4,
  );
  const stonePlazaMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: stonePlazaTex,
    normalMap: urbanPbr.sidewalkNormal,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughness: 0.52,
    metalness: 0.04,
    clearcoat: 0.35,
    clearcoatRoughness: 0.28,
  });

  const bikeLaneTex = makeCanvasTex(
    256,
    512,
    (ctx, w, h) => {
      // Rich brick-terracotta red bicycle lane matching Reference Photo #1
      ctx.fillStyle = '#9c3d30';
      ctx.fillRect(0, 0, w, h);
      // Subtle aggregate texture
      for (let i = 0; i < 650; i++) {
        const px = ((i * 73) % w);
        const py = ((i * 139) % h);
        ctx.fillStyle = i % 2 === 0 ? 'rgba(255,220,200,0.08)' : 'rgba(40,12,8,0.12)';
        ctx.fillRect(px, py, 3, 3);
      }
      // Crisp white edge lines
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(8, 0, 10, h);
      ctx.fillRect(w - 18, 0, 10, h);
      // Center dashed divider
      ctx.fillRect(w * 0.5 - 4, 24, 8, 120);
      ctx.fillRect(w * 0.5 - 4, 280, 8, 120);
      // Minimalist white painted bicycle icon
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 7;
      const cx = w * 0.5;
      const cy = 215;
      ctx.beginPath();
      ctx.arc(cx - 28, cy + 20, 18, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx + 28, cy + 20, 18, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - 28, cy + 20);
      ctx.lineTo(cx - 4, cy - 10);
      ctx.lineTo(cx + 22, cy - 10);
      ctx.lineTo(cx + 28, cy + 20);
      ctx.stroke();
    },
    1,
    18,
  );
  const bikeLaneMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: bikeLaneTex,
    roughness: 0.72,
    metalness: 0.04,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const concreteWhiteMat = new THREE.MeshStandardMaterial({
    color: 0xeef2f6,
    map: urbanPbr.stuccoMap,
    normalMap: urbanPbr.stuccoNormal,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.72,
    metalness: 0.05,
  });
  const warmStoneMat = new THREE.MeshStandardMaterial({
    color: 0xdccbb4,
    map: urbanPbr.stuccoMap,
    normalMap: urbanPbr.stuccoNormal,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughness: 0.82,
    metalness: 0.04,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.34,
    metalness: 0.82,
  });
  const glassCurtainMat = new THREE.MeshPhysicalMaterial({
    color: 0x1e3a5f,
    roughness: 0.1,
    metalness: 0.25,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    reflectivity: 0.95,
    transparent: true,
    opacity: 0.78,
  });
  const warmGlassGlowMat = new THREE.MeshStandardMaterial({
    color: 0xfef3c7,
    emissive: 0xfbbf24,
    emissiveIntensity: 1.25,
    roughness: 0.22,
    metalness: 0.1,
  });
  const lawnGrassMat = new THREE.MeshStandardMaterial({
    color: 0x2d6e32,
    roughness: 0.9,
    metalness: 0.02,
  });

  // =========================================================================
  // 1. DEDICATED BRICK-RED BICYCLE LANES + ZEBRA CROSSWALKS + BOLLARDS
  // =========================================================================
  const ewGaps: Array<{ z: number; halfW: number }> = [
    { z: -340, halfW: 5.5 },
    { z: -260, halfW: 5.5 },
    { z: -184, halfW: 5.5 },
    { z: -124, halfW: 5.5 },
    { z: -72, halfW: 5.5 },
    { z: -24, halfW: 5.5 },
    { z: 6, halfW: 6.2 },
    { z: 86, halfW: 5.5 },
    { z: 170, halfW: 5.5 },
    { z: 260, halfW: 5.5 },
    { z: 350, halfW: 5.5 },
  ];
  const bikeSegments: Array<{ zMin: number; zMax: number }> = [];
  let cursorZ: number = BIKE_LANE_CORRIDORS.minZ;
  for (const g of ewGaps) {
    const gapStart = g.z - g.halfW;
    if (gapStart - cursorZ > 4) {
      bikeSegments.push({ zMin: cursorZ, zMax: gapStart });
    }
    cursorZ = Math.max(cursorZ, g.z + g.halfW);
  }
  if (BIKE_LANE_CORRIDORS.maxZ - cursorZ > 4) {
    bikeSegments.push({ zMin: cursorZ, zMax: BIKE_LANE_CORRIDORS.maxZ });
  }

  const bikeGeo = new THREE.PlaneGeometry(1, 1);
  bikeGeo.rotateX(-Math.PI * 0.5);
  const bikeInst = new THREE.InstancedMesh(bikeGeo, bikeLaneMat, bikeSegments.length * 2);
  let bIdx = 0;
  for (const seg of bikeSegments) {
    const segLen = seg.zMax - seg.zMin;
    const segMidZ = (seg.zMin + seg.zMax) * 0.5;
    for (const bx of [BIKE_LANE_CORRIDORS.westX, BIKE_LANE_CORRIDORS.eastX]) {
      dummy.position.set(bx, 0.115, segMidZ);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(BIKE_LANE_CORRIDORS.width, 1, segLen);
      dummy.updateMatrix();
      bikeInst.setMatrixAt(bIdx++, dummy.matrix);
    }
  }
  bikeInst.instanceMatrix.needsUpdate = true;
  bikeInst.computeBoundingSphere();
  bikeInst.receiveShadow = true;
  group.add(bikeInst);

  // Curved Brick-Red Bike Loop & Wide Stone Promenade at Central Park East Corner (Photo #1)
  const parkLoopMesh = new THREE.Mesh(
    new THREE.RingGeometry(6.8, 8.6, 28, 1, -Math.PI * 0.5, Math.PI).rotateX(-Math.PI * 0.5),
    bikeLaneMat,
  );
  parkLoopMesh.position.set(-14.5, 0.125, -9);
  parkLoopMesh.receiveShadow = true;
  group.add(parkLoopMesh);

  // Zebra Crosswalks at Major Intersections (InstancedMesh)
  const cwStripeMat = new THREE.MeshStandardMaterial({
    color: 0xf1f5f9,
    roughness: 0.72,
    metalness: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const cwMatrices: THREE.Matrix4[] = [];
  for (const inter of TRAFFIC_SIGNAL_INTERSECTIONS) {
    for (const sideZ of [-1, 1]) {
      const cz = inter.z + sideZ * (inter.ewHalfW + 1.45);
      for (let sx = -inter.nsHalfW + 0.9; sx <= inter.nsHalfW - 0.9; sx += 1.45) {
        dummy.position.set(inter.x + sx, 0.115, cz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(0.75, 1, 2.3);
        dummy.updateMatrix();
        cwMatrices.push(dummy.matrix.clone());
      }
    }
    for (const sideX of [-1, 1]) {
      const cx = inter.x + sideX * (inter.nsHalfW + 1.45);
      for (let sz = -inter.ewHalfW + 0.9; sz <= inter.ewHalfW - 0.9; sz += 1.45) {
        dummy.position.set(cx, 0.115, inter.z + sz);
        dummy.rotation.set(0, Math.PI * 0.5, 0);
        dummy.scale.set(0.75, 1, 2.3);
        dummy.updateMatrix();
        cwMatrices.push(dummy.matrix.clone());
      }
    }
  }
  const cwGeo = new THREE.PlaneGeometry(1, 1);
  cwGeo.rotateX(-Math.PI * 0.5);
  const cwInst = new THREE.InstancedMesh(cwGeo, cwStripeMat, cwMatrices.length);
  cwMatrices.forEach((m, i) => cwInst.setMatrixAt(i, m));
  cwInst.instanceMatrix.needsUpdate = true;
  cwInst.computeBoundingSphere();
  group.add(cwInst);

  // Sleek Boulevard Sidewalk Safety Bollards lining Central Blvd (Photo #2)
  const bollardMatrices: THREE.Matrix4[] = [];
  for (const seg of bikeSegments) {
    if (seg.zMax < -170 || seg.zMin > 175) continue;
    for (let bz = Math.max(-168, seg.zMin + 2.5); bz <= Math.min(168, seg.zMax - 2.5); bz += 5.5) {
      for (const bx of [-6.78, 6.78]) {
        dummy.position.set(bx, 0.52, bz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        bollardMatrices.push(dummy.matrix.clone());
      }
    }
  }
  const bollardGeo = new THREE.CylinderGeometry(0.085, 0.1, 0.85, 8);
  const bollardInst = new THREE.InstancedMesh(bollardGeo, darkMetalMat, Math.max(1, bollardMatrices.length));
  bollardMatrices.forEach((m, i) => bollardInst.setMatrixAt(i, m));
  bollardInst.instanceMatrix.needsUpdate = true;
  bollardInst.computeBoundingSphere();
  group.add(bollardInst);

  // =========================================================================
  // 2. GRAND CENTRAL CITY PARK & WARM ILLUMINATED GABLED PAVILION (-29, -9)
  // =========================================================================
  const parkGroup = new THREE.Group();
  parkGroup.position.set(-29, 0, -9);

  // Patterned Travertine Promenade Plaza Slab covering East park plaza + walkway
  const parkPlaza = new THREE.Mesh(new THREE.BoxGeometry(36, 0.24, 16.4), stonePlazaMat);
  parkPlaza.position.set(0, 0.13, 0);
  parkPlaza.receiveShadow = true;
  parkGroup.add(parkPlaza);

  // Lush Green Landscaped Lawns flanking the Central Pavilion & Fountain
  for (const [lx, lz, lw, ld] of [
    [-9.5, -3.5, 13.5, 6.4],
    [-9.5, 4.2, 13.5, 5.2],
    [6.5, -4.8, 10.5, 4.4],
    [6.5, 4.8, 10.5, 4.4],
  ]) {
    const lawn = new THREE.Mesh(new THREE.BoxGeometry(lw, 0.14, ld), lawnGrassMat);
    lawn.position.set(lx, 0.26, lz);
    lawn.receiveShadow = true;
    parkGroup.add(lawn);
  }

  // Warm Illuminated Gabled Glass Park Pavilion (Photo #1 Centerpiece)
  const pavBase = new THREE.Mesh(new THREE.BoxGeometry(10.8, 0.35, 7.6), warmStoneMat);
  pavBase.position.set(0, 0.36, 0);
  parkGroup.add(pavBase);

  const pavWarmCore = new THREE.Mesh(new THREE.BoxGeometry(9.2, 3.3, 6.0), warmGlassGlowMat);
  pavWarmCore.position.set(0, 2.15, 0);
  parkGroup.add(pavWarmCore);

  // Dark Architectural Framing Pillars around Pavilion
  for (const px of [-4.9, 0, 4.9]) {
    for (const pz of [-3.3, 3.3]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.36, 3.6, 0.36), darkMetalMat);
      col.position.set(px, 2.25, pz);
      parkGroup.add(col);
    }
  }
  // Steep Architectural Pitched Gable Roof + Golden Star Lantern Crown
  const roofPitchL = new THREE.Mesh(new THREE.BoxGeometry(12.2, 0.28, 4.6), darkMetalMat);
  roofPitchL.position.set(0, 4.75, -1.9);
  roofPitchL.rotation.x = 0.44;
  parkGroup.add(roofPitchL);
  const roofPitchR = new THREE.Mesh(new THREE.BoxGeometry(12.2, 0.28, 4.6), darkMetalMat);
  roofPitchR.position.set(0, 4.75, 1.9);
  roofPitchR.rotation.x = -0.44;
  parkGroup.add(roofPitchR);
  const gableStar = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.62, 0),
    new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xfacc15, emissiveIntensity: 2.0 }),
  );
  gableStar.position.set(4.8, 6.2, 0);
  parkGroup.add(gableStar);

  // Multi-Tier Circular Plaza Fountain at East Edge (local x = 12.5 => world x = -16.5, z = -9)
  const fRim = new THREE.Mesh(new THREE.TorusGeometry(2.15, 0.24, 10, 24).rotateX(Math.PI * 0.5), warmStoneMat);
  fRim.position.set(12.5, 0.42, 0);
  parkGroup.add(fRim);
  const fWaterMat = new THREE.MeshPhysicalMaterial({
    color: 0x0ea5e9,
    emissive: 0x0369a1,
    emissiveIntensity: 0.35,
    roughness: 0.08,
    metalness: 0.1,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.86,
  });
  const fWater = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 2.0, 0.18, 22), fWaterMat);
  fWater.position.set(12.5, 0.35, 0);
  parkGroup.add(fWater);
  const fSpire = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.48, 1.35, 12), warmStoneMat);
  fSpire.position.set(12.5, 0.9, 0);
  parkGroup.add(fSpire);
  const fJetRing = new THREE.Mesh(
    new THREE.CylinderGeometry(0.42, 0.14, 1.25, 12, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.55, side: THREE.DoubleSide }),
  );
  fJetRing.position.set(12.5, 1.85, 0);
  parkGroup.add(fJetRing);
  group.add(parkGroup);

  // =========================================================================
  // 3. INTERNATIONAL CITY HOSPITAL ("مستشفى المدينة الدولي" at 27, 25)
  // =========================================================================
  const hospGroup = new THREE.Group();
  hospGroup.position.set(27, 0, 25);

  const hospPlaza = new THREE.Mesh(new THREE.BoxGeometry(28, 0.26, 20), stonePlazaMat);
  hospPlaza.position.set(-2, 0.14, 0);
  hospPlaza.receiveShadow = true;
  hospGroup.add(hospPlaza);

  // Hollow enterable Hospital Lobby Walls (West door open at local z: -2.2..+2.2 => world z: 22.8..27.2)
  const hLobbyWallS = new THREE.Mesh(new THREE.BoxGeometry(22, 4.4, 1.0), concreteWhiteMat);
  hLobbyWallS.position.set(0, 2.2, 7.0);
  const hLobbyWallN = new THREE.Mesh(new THREE.BoxGeometry(22, 4.4, 1.0), concreteWhiteMat);
  hLobbyWallN.position.set(0, 2.2, -7.0);
  const hLobbyWallE = new THREE.Mesh(new THREE.BoxGeometry(1.0, 4.4, 15.0), concreteWhiteMat);
  hLobbyWallE.position.set(10.5, 2.2, 0);
  const hLobbyWallWN = new THREE.Mesh(new THREE.BoxGeometry(1.0, 4.4, 5.2), concreteWhiteMat);
  hLobbyWallWN.position.set(-10.5, 2.2, -4.9);
  const hLobbyWallWS = new THREE.Mesh(new THREE.BoxGeometry(1.0, 4.4, 5.2), concreteWhiteMat);
  hLobbyWallWS.position.set(-10.5, 2.2, 4.9);
  const hReceptionGlow = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.6, 5.0), warmGlassGlowMat);
  hReceptionGlow.position.set(6.5, 1.35, 0);
  hospGroup.add(hLobbyWallS, hLobbyWallN, hLobbyWallE, hLobbyWallWN, hLobbyWallWS, hReceptionGlow);

  // Upper 5 Clinical Hospital Stories + Architectural Curtain-Wall Glass Banding
  const hospUpperBody = new THREE.Mesh(new THREE.BoxGeometry(22.2, 16.8, 15.2), concreteWhiteMat);
  hospUpperBody.position.set(0, 12.8, 0);
  hospUpperBody.castShadow = true;
  hospUpperBody.receiveShadow = true;
  hospGroup.add(hospUpperBody);

  for (let fl = 0; fl < 4; fl++) {
    const winBand = new THREE.Mesh(new THREE.BoxGeometry(22.45, 2.0, 14.2), glassCurtainMat);
    winBand.position.set(0, 6.8 + fl * 3.8, 0);
    hospGroup.add(winBand);
  }
  const hospRoofParapet = new THREE.Mesh(new THREE.BoxGeometry(22.8, 0.9, 15.8), darkMetalMat);
  hospRoofParapet.position.set(0, 21.4, 0);
  hospGroup.add(hospRoofParapet);

  // Rooftop Helipad Pad ("H")
  const hospHeliRing = new THREE.Mesh(
    new THREE.RingGeometry(2.8, 3.2, 24).rotateX(-Math.PI * 0.5),
    new THREE.MeshBasicMaterial({ color: 0xfacc15 }),
  );
  hospHeliRing.position.set(3, 21.88, 0);
  hospGroup.add(hospHeliRing);

  // Large Illuminated "مستشفى المدينة الدولي" + Red Crescent Emblem Facing Grand Baghdad Blvd (-X)
  const hospSignMat = createArabicSignMaterial(
    1024,
    512,
    '#0f2942',
    '#38bdf8',
    'مستشفى المدينة الدولي',
    'INTERNATIONAL CITY HOSPITAL',
    0.96,
    'crescent',
  );
  const hospSignBoard = new THREE.Mesh(new THREE.BoxGeometry(0.32, 9.2, 12.4), hospSignMat);
  hospSignBoard.position.set(-11.3, 15.6, 0);
  hospSignBoard.rotation.y = Math.PI * 0.5;
  hospGroup.add(hospSignBoard);

  // Emergency Canopy Portico facing Blvd (-X)
  const hospCanopy = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.45, 7.6), concreteWhiteMat);
  hospCanopy.position.set(-13.8, 4.3, 0);
  hospGroup.add(hospCanopy);
  for (const cz of [-3.3, 3.3]) {
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.25, 4.2, 10), darkMetalMat);
    pillar.position.set(-16.2, 2.15, cz);
    hospGroup.add(pillar);
  }
  const emergSignMat = createArabicSignMaterial(512, 128, '#7f1d1d', '#fca5a5', 'طوارئ 24 ساعة', 'EMERGENCY', 1.1);
  const emergSign = new THREE.Mesh(new THREE.BoxGeometry(0.25, 1.0, 5.8), emergSignMat);
  emergSign.position.set(-16.95, 4.6, 0);
  emergSign.rotation.y = Math.PI * 0.5;
  hospGroup.add(emergSign);
  group.add(hospGroup);

  // =========================================================================
  // 4. BAGHDAD GRAND HOTEL, ASIACELL PODIUM & OUTDOOR CAFE PROMENADE (-31, 25)
  // =========================================================================
  const hotelGroup = new THREE.Group();
  hotelGroup.position.set(-31, 0, 25);

  // Wide Outdoor Cafe Stone Terrace extending east toward the Blvd sidewalk
  const cafeTerrace = new THREE.Mesh(new THREE.BoxGeometry(36, 0.26, 18), stonePlazaMat);
  cafeTerrace.position.set(4.5, 0.14, 0);
  cafeTerrace.receiveShadow = true;
  hotelGroup.add(cafeTerrace);

  // Enterable Ground-Floor Retail & Cafe Glass Lobby (East door open at z: -2.2..+2.2)
  const hotWallN = new THREE.Mesh(new THREE.BoxGeometry(24, 4.6, 1.0), warmStoneMat);
  hotWallN.position.set(0, 2.3, -6.5);
  const hotWallS = new THREE.Mesh(new THREE.BoxGeometry(24, 4.6, 1.0), warmStoneMat);
  hotWallS.position.set(0, 2.3, 6.5);
  const hotWallW = new THREE.Mesh(new THREE.BoxGeometry(1.0, 4.6, 14.0), warmStoneMat);
  hotWallW.position.set(-11.5, 2.3, 0);
  const hotWallEN = new THREE.Mesh(new THREE.BoxGeometry(1.0, 4.6, 4.8), warmGlassGlowMat);
  hotWallEN.position.set(11.5, 2.3, -4.6);
  const hotWallES = new THREE.Mesh(new THREE.BoxGeometry(1.0, 4.6, 4.8), warmGlassGlowMat);
  hotWallES.position.set(11.5, 2.3, 4.6);
  hotelGroup.add(hotWallN, hotWallS, hotWallW, hotWallEN, hotWallES);

  // Upper Luxury Hotel Glass Tower (6 stories, stepped warm limestone fins)
  const hotelBody = new THREE.Mesh(new THREE.BoxGeometry(24.2, 19.4, 14.2), warmStoneMat);
  hotelBody.position.set(0, 14.3, 0);
  hotelBody.castShadow = true;
  hotelBody.receiveShadow = true;
  hotelGroup.add(hotelBody);
  for (let fl = 0; fl < 5; fl++) {
    const hWin = new THREE.Mesh(new THREE.BoxGeometry(24.5, 2.2, 12.8), glassCurtainMat);
    hWin.position.set(0, 7.0 + fl * 3.5, 0);
    hotelGroup.add(hWin);
  }
  const hotelRoofGlow = new THREE.Mesh(
    new THREE.BoxGeometry(24.8, 0.55, 14.8),
    new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0ea5e9, emissiveIntensity: 1.4 }),
  );
  hotelRoofGlow.position.set(0, 24.2, 0);
  hotelGroup.add(hotelRoofGlow);

  // Illuminated "Asiacell - شركة العراق للاتصالات" Glass Podium Billboard Facing Blvd (+X) (Photo #2!)
  const asiacellMat = createArabicSignMaterial(
    1024,
    256,
    '#0f172a',
    '#f43f5e',
    'Asiacell • شركة العراق للاتصالات',
    'BAGHDAD TELECOM PLAZA',
    1.12,
    'logo_red',
  );
  const asiacellBoard = new THREE.Mesh(new THREE.BoxGeometry(0.32, 3.2, 12.2), asiacellMat);
  asiacellBoard.position.set(12.3, 7.6, 0);
  asiacellBoard.rotation.y = Math.PI * 0.5;
  hotelGroup.add(asiacellBoard);

  // Outdoor Café Patio Umbrellas + Bistro Tables (InstancedMesh)
  const umbrellaTopMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.65, side: THREE.DoubleSide });
  const woodCafeMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.72 });
  const umbrellaGeo = mergeGeometries([
    new THREE.CylinderGeometry(0.05, 0.06, 2.45, 8).translate(0, 1.22, 0).toNonIndexed(),
    new THREE.ConeGeometry(1.55, 0.62, 10).translate(0, 2.55, 0).toNonIndexed(),
  ])!;
  const cafeTableGeo = mergeGeometries([
    new THREE.CylinderGeometry(0.55, 0.55, 0.08, 12).translate(0, 0.78, 0).toNonIndexed(),
    new THREE.CylinderGeometry(0.06, 0.25, 0.76, 10).translate(0, 0.38, 0).toNonIndexed(),
  ])!;
  const cafeOffsets: Array<[number, number]> = [
    [15.2, -5.2],
    [15.2, -1.6],
    [15.2, 1.8],
    [15.2, 5.2],
    [18.2, -3.5],
    [18.2, 3.5],
  ];
  const umbInst = new THREE.InstancedMesh(umbrellaGeo, umbrellaTopMat, cafeOffsets.length);
  const tblInst = new THREE.InstancedMesh(cafeTableGeo, woodCafeMat, cafeOffsets.length);
  cafeOffsets.forEach(([ox, oz], ci) => {
    dummy.position.set(ox, 0.27, oz);
    dummy.rotation.set(0, ci * 0.6, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    umbInst.setMatrixAt(ci, dummy.matrix);
    tblInst.setMatrixAt(ci, dummy.matrix);
  });
  umbInst.instanceMatrix.needsUpdate = true;
  tblInst.instanceMatrix.needsUpdate = true;
  umbInst.computeBoundingSphere();
  tblInst.computeBoundingSphere();
  hotelGroup.add(umbInst, tblInst);
  group.add(hotelGroup);

  // =========================================================================
  // 5. BAGHDAD CENTRAL SHOPPING MALL (-29, 104)
  // =========================================================================
  const mallGroup = new THREE.Group();
  mallGroup.position.set(-29, 0, 104);

  const mallPlaza = new THREE.Mesh(new THREE.BoxGeometry(30, 0.26, 20), stonePlazaMat);
  mallPlaza.position.set(1.5, 0.14, 0);
  mallPlaza.receiveShadow = true;
  mallGroup.add(mallPlaza);

  const mallWallN = new THREE.Mesh(new THREE.BoxGeometry(24, 4.6, 1.0), warmStoneMat);
  mallWallN.position.set(0, 2.3, -7.5);
  const mallWallS = new THREE.Mesh(new THREE.BoxGeometry(24, 4.6, 1.0), warmStoneMat);
  mallWallS.position.set(0, 2.3, 7.5);
  const mallWallW = new THREE.Mesh(new THREE.BoxGeometry(1.0, 4.6, 16.0), warmStoneMat);
  mallWallW.position.set(-11.5, 2.3, 0);
  const mallWallEN = new THREE.Mesh(new THREE.BoxGeometry(1.0, 4.6, 5.5), warmGlassGlowMat);
  mallWallEN.position.set(11.5, 2.3, -5.25);
  const mallWallES = new THREE.Mesh(new THREE.BoxGeometry(1.0, 4.6, 5.5), warmGlassGlowMat);
  mallWallES.position.set(11.5, 2.3, 5.25);
  mallGroup.add(mallWallN, mallWallS, mallWallW, mallWallEN, mallWallES);

  const mallUpper = new THREE.Mesh(new THREE.BoxGeometry(24.2, 10.4, 16.2), glassCurtainMat);
  mallUpper.position.set(0, 9.8, 0);
  mallUpper.castShadow = true;
  mallGroup.add(mallUpper);

  const mallSignMat = createArabicSignMaterial(
    1024,
    256,
    '#1e1b4b',
    '#f59e0b',
    'مول بغداد المركزي',
    'BAGHDAD CENTRAL MALL • CINEMA',
    1.15,
  );
  const mallSign = new THREE.Mesh(new THREE.BoxGeometry(0.35, 3.0, 12.6), mallSignMat);
  mallSign.position.set(12.3, 12.8, 0);
  mallSign.rotation.y = Math.PI * 0.5;
  mallGroup.add(mallSign);
  group.add(mallGroup);

  // =========================================================================
  // 6. MULTI-STORY CONCRETE PARKING GARAGE (-87, 44)
  // =========================================================================
  const garageGroup = new THREE.Group();
  garageGroup.position.set(-87, 0, 44);

  const garageDeckMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.85, metalness: 0.08 });
  for (let lv = 0; lv < 3; lv++) {
    const dy = 0.25 + lv * 3.8;
    const slab = new THREE.Mesh(new THREE.BoxGeometry(28, 0.35, 22), garageDeckMat);
    slab.position.set(0, dy, 0);
    slab.receiveShadow = true;
    garageGroup.add(slab);
    if (lv > 0) {
      // Concrete perimeter parapets
      for (const pz of [-10.7, 10.7]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(28, 1.05, 0.45), concreteWhiteMat);
        rail.position.set(0, dy + 0.65, pz);
        garageGroup.add(rail);
      }
      for (const px of [-13.7, 13.7]) {
        const railX = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.05, 22), concreteWhiteMat);
        railX.position.set(px, dy + 0.65, 0);
        garageGroup.add(railX);
      }
    }
  }
  // Structural concrete pillars around Garage
  for (const px of [-13.2, -4.4, 4.4, 13.2]) {
    for (const pz of [-10.2, 10.2]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.85, 8.2, 0.85), concreteWhiteMat);
      col.position.set(px, 4.1, pz);
      garageGroup.add(col);
    }
  }
  // Sloped Interior Drive Ramp between decks
  const ramp = new THREE.Mesh(new THREE.BoxGeometry(10.5, 0.3, 4.2), garageDeckMat);
  ramp.position.set(-2, 2.15, 0);
  ramp.rotation.z = 0.34;
  garageGroup.add(ramp);

  // Glowing Green "P • موقف سيارات" Sign
  const parkSignMat = createArabicSignMaterial(
    512,
    256,
    '#064e3b',
    '#4ade80',
    'موقف بغداد',
    'PARKING',
    1.1,
    'parking',
  );
  const parkSign = new THREE.Mesh(new THREE.BoxGeometry(0.32, 2.4, 6.2), parkSignMat);
  parkSign.position.set(14.1, 6.4, 0);
  parkSign.rotation.y = Math.PI * 0.5;
  garageGroup.add(parkSign);

  // GPU-instanced Parked Cars inside Multi-Story Garage Decks (levels 1 & 2)
  const garageCarBodyGeo = new THREE.BoxGeometry(4.2, 1.15, 1.85);
  const garageCarMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.24,
    metalness: 0.45,
    clearcoat: 0.9,
  });
  const garageCarSlots: Array<{ x: number; y: number; z: number; hex: number }> = [];
  const garCarColors = [0x0f172a, 0xe2e8f0, 0x334155, 0x991b1b, 0x1d4ed8, 0xcbd5e1];
  let gcIdx = 0;
  for (const yDeck of [4.62, 8.42]) {
    for (const gx of [-10, -5, 0, 5, 10]) {
      for (const gz of [-7.4, 7.4]) {
        garageCarSlots.push({ x: gx, y: yDeck, z: gz, hex: garCarColors[gcIdx++ % garCarColors.length] });
      }
    }
  }
  const garageCarsInst = new THREE.InstancedMesh(garageCarBodyGeo, garageCarMat, garageCarSlots.length);
  const gcCol = new THREE.Color();
  garageCarSlots.forEach((slot, i) => {
    dummy.position.set(slot.x, slot.y, slot.z);
    dummy.rotation.set(0, Math.PI * 0.5, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    garageCarsInst.setMatrixAt(i, dummy.matrix);
    garageCarsInst.setColorAt(i, gcCol.setHex(slot.hex));
  });
  garageCarsInst.instanceMatrix.needsUpdate = true;
  if (garageCarsInst.instanceColor) garageCarsInst.instanceColor.needsUpdate = true;
  garageCarsInst.computeBoundingSphere();
  garageGroup.add(garageCarsInst);
  group.add(garageGroup);

  // =========================================================================
  // 7. CORPORATE ROOFTOP LOGOS, DIGITAL LED BILLBOARDS & STREET BANNERS
  // =========================================================================
  const rooftopLogos: Array<{
    bldgIdx: number;
    titleAr: string;
    subEn: string;
    bg: string;
    accent: string;
    emblem?: 'crescent' | 'logo_red' | 'emirates' | 'parking';
  }> = [
    { bldgIdx: 6, titleAr: 'طيران الإمارات', subEn: 'Emirates', bg: '#0f172a', accent: '#ef4444', emblem: 'emirates' },
    { bldgIdx: 4, titleAr: 'آسياسيل', subEn: 'Asiacell Telecom', bg: '#1e1b4b', accent: '#f43f5e', emblem: 'logo_red' },
    { bldgIdx: 2, titleAr: 'مصرف الرافدين', subEn: 'RAFIDAIN BANK', bg: '#064e3b', accent: '#fbbf24' },
    { bldgIdx: 12, titleAr: 'زين العراق', subEn: 'ZAIN IRAQ', bg: '#172554', accent: '#38bdf8' },
    { bldgIdx: 13, titleAr: 'برج بغداد', subEn: 'BAGHDAD TOWER', bg: '#1e293b', accent: '#a855f7' },
  ];
  for (const rl of rooftopLogos) {
    const spec = CITY_BUILDING_SPECS[rl.bldgIdx];
    if (!spec) continue;
    const signMat = createArabicSignMaterial(512, 256, rl.bg, rl.accent, rl.titleAr, rl.subEn, 1.15, rl.emblem);
    const boardW = Math.min(10.5, spec.w * 0.72);
    const board = new THREE.Mesh(new THREE.BoxGeometry(boardW, 2.7, 0.35), signMat);
    board.position.set(spec.x, spec.h - 1.5, spec.z + spec.d * 0.38);
    group.add(board);
  }

  // Tall Vibrant Digital LED Billboards along Grand Baghdad Blvd (Photo #2)
  const ledCanvas = document.createElement('canvas');
  ledCanvas.width = 512;
  ledCanvas.height = 512;
  const ledCtx = ledCanvas.getContext('2d')!;
  const ledTex = new THREE.CanvasTexture(ledCanvas);
  ledTex.colorSpace = THREE.SRGBColorSpace;
  ledTex.anisotropy = 8;
  const drawLedBillboard = (phase: number) => {
    const g = ledCtx.createLinearGradient(0, 0, 512, 512);
    g.addColorStop(0, '#0f172a');
    g.addColorStop(0.5, phase % 2 < 1 ? '#312e81' : '#064e3b');
    g.addColorStop(1, '#701a75');
    ledCtx.fillStyle = g;
    ledCtx.fillRect(0, 0, 512, 512);
    ledCtx.fillStyle = '#38bdf8';
    ledCtx.font = '900 54px system-ui, sans-serif';
    ledCtx.textAlign = 'center';
    ledCtx.fillText('BAGHDAD 2030', 256, 165);
    ledCtx.fillStyle = '#f8fafc';
    ledCtx.font = 'bold 46px "Cairo", system-ui, sans-serif';
    ledCtx.fillText('مدينة السلام والمستقبل', 256, 255);
    ledCtx.fillStyle = '#facc15';
    ledCtx.font = 'bold 34px system-ui, sans-serif';
    ledCtx.fillText('OPEN WORLD METROPOLIS', 256, 335);
    ledTex.needsUpdate = true;
  };
  drawLedBillboard(0);
  const ledMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: ledTex,
    emissive: 0xffffff,
    emissiveMap: ledTex,
    emissiveIntensity: 1.25,
    roughness: 0.2,
  });
  for (const [bx, bz, yaw] of [
    [12.4, -36, -0.35],
    [-12.4, -84, 0.35],
    [12.4, -138, -0.35],
  ]) {
    const pylon = new THREE.Group();
    pylon.position.set(bx, 0, bz);
    pylon.rotation.y = yaw;
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.36, 9.5, 10), darkMetalMat);
    mast.position.y = 4.75;
    const screen = new THREE.Mesh(new THREE.BoxGeometry(5.8, 6.2, 0.35), ledMat);
    screen.position.y = 10.6;
    pylon.add(mast, screen);
    group.add(pylon);
  }

  // Colorful Iraqi & Municipal Boulevard Pole Banners along x = ±7.9 (Photo #1 & #2)
  const bannerTex = makeCanvasTex(128, 256, (ctx, w, h) => {
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(0, 0, w, h * 0.34);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, h * 0.34, w, h * 0.32);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, h * 0.66, w, h * 0.34);
    ctx.fillStyle = '#15803d';
    ctx.font = 'bold 26px "Cairo", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('الله أكبر', w * 0.5, h * 0.52);
  });
  const bannerMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: bannerTex,
    roughness: 0.5,
    side: THREE.DoubleSide,
  });
  const bannerGeo = new THREE.PlaneGeometry(0.62, 1.55);
  const bannerSpots: Array<[number, number]> = [];
  for (let bz = -165; bz <= 165; bz += 26) {
    if (Math.abs(bz - 6) < 9 || Math.abs(bz + 24) < 8 || Math.abs(bz - 86) < 8) continue;
    bannerSpots.push([-8.05, bz], [8.05, bz]);
  }
  const bannerInst = new THREE.InstancedMesh(bannerGeo, bannerMat, bannerSpots.length);
  bannerSpots.forEach(([bx, bz], i) => {
    dummy.position.set(bx, 4.6, bz);
    dummy.rotation.set(0, bx < 0 ? 0 : Math.PI, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    bannerInst.setMatrixAt(i, dummy.matrix);
  });
  bannerInst.instanceMatrix.needsUpdate = true;
  bannerInst.computeBoundingSphere();
  group.add(bannerInst);

  // Golden Fairy-Light Wrapped Boulevard Palms along Downtown Grand Baghdad Blvd (Photo #2)
  const fairyGlowMat = new THREE.MeshStandardMaterial({
    color: 0xfef08a,
    emissive: 0xfbbf24,
    emissiveIntensity: 1.9,
    roughness: 0.2,
  });
  const palmRingGeo = new THREE.CylinderGeometry(0.28, 0.32, 3.3, 8, 1, true);
  const palmFairyCoords: Array<[number, number]> = [];
  for (let pz = -105; pz <= 110; pz += 18) {
    if (Math.abs(pz - 6) < 9 || Math.abs(pz + 24) < 8 || Math.abs(pz - 86) < 8) continue;
    palmFairyCoords.push([-9.6, pz], [9.6, pz]);
  }
  const fairyStemInst = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.22, 0.34, 5.2, 8).translate(0, 2.6, 0),
    warmStoneMat,
    palmFairyCoords.length,
  );
  const fairyCrownInst = new THREE.InstancedMesh(
    new THREE.ConeGeometry(2.1, 1.6, 7).translate(0, 5.4, 0),
    lawnGrassMat,
    palmFairyCoords.length,
  );
  const fairyWrapInst = new THREE.InstancedMesh(palmRingGeo, fairyGlowMat, palmFairyCoords.length);
  palmFairyCoords.forEach(([px, pz], i) => {
    dummy.position.set(px, 0.14, pz);
    dummy.rotation.set(0, i * 0.7, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    fairyStemInst.setMatrixAt(i, dummy.matrix);
    fairyCrownInst.setMatrixAt(i, dummy.matrix);
    dummy.position.set(px, 2.55, pz);
    dummy.updateMatrix();
    fairyWrapInst.setMatrixAt(i, dummy.matrix);
  });
  for (const inst of [fairyStemInst, fairyCrownInst, fairyWrapInst]) {
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
  }
  group.add(fairyStemInst, fairyCrownInst, fairyWrapInst);

  // =========================================================================
  // 8. FUNCTIONING 3D INTERSECTION TRAFFIC LIGHT GANTRIES
  // =========================================================================
  const poleParts = mergeGeometries([
    new THREE.CylinderGeometry(0.14, 0.19, 6.2, 8).translate(0, 3.1, 0).toNonIndexed(),
    new THREE.CylinderGeometry(0.11, 0.14, 5.6, 8).rotateZ(Math.PI * 0.5).translate(-2.8, 6.0, 0).toNonIndexed(),
  ])!;
  const signalPoleInst = new THREE.InstancedMesh(poleParts, darkMetalMat, TRAFFIC_SIGNAL_INTERSECTIONS.length * 2);

  // Dynamic emissive bulbs per NS / EW aspect
  const nsRedMat = new THREE.MeshStandardMaterial({ color: 0x450a0a, emissive: 0xef4444, emissiveIntensity: 0.1 });
  const nsYellowMat = new THREE.MeshStandardMaterial({ color: 0x451a03, emissive: 0xf59e0b, emissiveIntensity: 0.1 });
  const nsGreenMat = new THREE.MeshStandardMaterial({ color: 0x052e16, emissive: 0x22c55e, emissiveIntensity: 1.9 });
  const ewRedMat = new THREE.MeshStandardMaterial({ color: 0x450a0a, emissive: 0xef4444, emissiveIntensity: 1.9 });
  const ewYellowMat = new THREE.MeshStandardMaterial({ color: 0x451a03, emissive: 0xf59e0b, emissiveIntensity: 0.1 });
  const ewGreenMat = new THREE.MeshStandardMaterial({ color: 0x052e16, emissive: 0x22c55e, emissiveIntensity: 0.1 });

  const housingGeo = new THREE.BoxGeometry(0.45, 1.35, 0.45);
  const lensGeo = new THREE.SphereGeometry(0.16, 8, 8);
  const sigCount = TRAFFIC_SIGNAL_INTERSECTIONS.length;
  const sigBoxInst = new THREE.InstancedMesh(housingGeo, darkMetalMat, sigCount * 2);
  const nsRedInst = new THREE.InstancedMesh(lensGeo, nsRedMat, sigCount);
  const nsYelInst = new THREE.InstancedMesh(lensGeo, nsYellowMat, sigCount);
  const nsGrnInst = new THREE.InstancedMesh(lensGeo, nsGreenMat, sigCount);
  const ewRedInst = new THREE.InstancedMesh(lensGeo, ewRedMat, sigCount);
  const ewYelInst = new THREE.InstancedMesh(lensGeo, ewYellowMat, sigCount);
  const ewGrnInst = new THREE.InstancedMesh(lensGeo, ewGreenMat, sigCount);

  TRAFFIC_SIGNAL_INTERSECTIONS.forEach((inter, i) => {
    // Pole 0: N-S traffic signal at SE corner overhanging boulevard
    const p0x = inter.x + inter.nsHalfW + 0.8;
    const p0z = inter.z + inter.ewHalfW + 0.8;
    dummy.position.set(p0x, 0.1, p0z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    signalPoleInst.setMatrixAt(i * 2, dummy.matrix);

    dummy.position.set(p0x - 3.6, 5.7, p0z);
    dummy.updateMatrix();
    sigBoxInst.setMatrixAt(i * 2, dummy.matrix);
    dummy.position.set(p0x - 3.6, 6.1, p0z - 0.22);
    dummy.updateMatrix();
    nsRedInst.setMatrixAt(i, dummy.matrix);
    dummy.position.set(p0x - 3.6, 5.7, p0z - 0.22);
    dummy.updateMatrix();
    nsYelInst.setMatrixAt(i, dummy.matrix);
    dummy.position.set(p0x - 3.6, 5.3, p0z - 0.22);
    dummy.updateMatrix();
    nsGrnInst.setMatrixAt(i, dummy.matrix);

    // Pole 1: E-W traffic signal at NW corner overhanging cross street
    const p1x = inter.x - inter.nsHalfW - 0.8;
    const p1z = inter.z - inter.ewHalfW - 0.8;
    dummy.position.set(p1x, 0.1, p1z);
    dummy.rotation.set(0, Math.PI * 0.5, 0);
    dummy.updateMatrix();
    signalPoleInst.setMatrixAt(i * 2 + 1, dummy.matrix);

    dummy.position.set(p1x, 5.7, p1z + 3.6);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    sigBoxInst.setMatrixAt(i * 2 + 1, dummy.matrix);
    dummy.position.set(p1x + 0.22, 6.1, p1z + 3.6);
    dummy.updateMatrix();
    ewRedInst.setMatrixAt(i, dummy.matrix);
    dummy.position.set(p1x + 0.22, 5.7, p1z + 3.6);
    dummy.updateMatrix();
    ewYelInst.setMatrixAt(i, dummy.matrix);
    dummy.position.set(p1x + 0.22, 5.3, p1z + 3.6);
    dummy.updateMatrix();
    ewGrnInst.setMatrixAt(i, dummy.matrix);
  });
  for (const inst of [
    signalPoleInst,
    sigBoxInst,
    nsRedInst,
    nsYelInst,
    nsGrnInst,
    ewRedInst,
    ewYelInst,
    ewGrnInst,
  ]) {
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    group.add(inst);
  }

  // =========================================================================
  // 9. SEPARATED FOOTHILLS RIDGE & MONUMENTAL "قاعدة الجيش العراقي" GATE
  // =========================================================================
  const foothillsGroup = new THREE.Group();
  const hillMat = new THREE.MeshStandardMaterial({
    color: 0x8a7d65,
    map: urbanPbr.stuccoMap,
    roughness: 0.96,
    metalness: 0.02,
  });
  // Sculpted foothills completely outside residential core & clear of Airbase Runway (x=48, z:728..946)
  const hillSpecs: Array<[number, number, number, number, number]> = [
    [-380, 545, 110, 44, 65],
    [-295, 515, 78, 34, 48],
    [-110, 518, 86, 38, 52],
    [-25, 545, 76, 32, 48],
    [168, 495, 72, 34, 58],
    [-465, 610, 95, 48, 70],
  ];
  for (const [hx, hz, rx, ry, rz] of hillSpecs) {
    const mound = new THREE.Mesh(new THREE.ConeGeometry(1, 1, 9), hillMat);
    mound.position.set(hx, ry * 0.44, hz);
    mound.scale.set(rx, ry, rz);
    mound.rotation.y = (hx + hz) * 0.013;
    mound.receiveShadow = true;
    foothillsGroup.add(mound);
  }

  // Hillside Red/White Lattice Radio Mast + Elevated Watchtowers overlooking separated base (Photo #2)
  const mastGroup = new THREE.Group();
  mastGroup.position.set(-112, 34, 516);
  for (let seg = 0; seg < 6; seg++) {
    const isRed = seg % 2 === 0;
    const mSeg = new THREE.Mesh(
      new THREE.CylinderGeometry(1.1 - seg * 0.14, 1.3 - seg * 0.14, 7.5, 6),
      new THREE.MeshStandardMaterial({ color: isRed ? 0xdc2626 : 0xf8fafc, roughness: 0.45 }),
    );
    mSeg.position.y = seg * 7.4;
    mastGroup.add(mSeg);
  }
  const mastBeacon = new THREE.Mesh(
    new THREE.SphereGeometry(0.65, 10, 10),
    new THREE.MeshStandardMaterial({ color: 0xff0000, emissive: 0xef4444, emissiveIntensity: 2.2 }),
  );
  mastBeacon.position.y = 43.5;
  mastGroup.add(mastBeacon);
  foothillsGroup.add(mastGroup);

  // Monumental Arched Gatehouse: "قاعدة الجيش العراقي" at Separated Military Mega-Base North Entrance
  const gateGroup = new THREE.Group();
  gateGroup.position.set(FORTIFIED_TRAINING_BASE.centerX, 0, FORTIFIED_TRAINING_BASE.gateZ - 2.5);
  for (const px of [-16.5, 16.5]) {
    const pylon = new THREE.Mesh(new THREE.BoxGeometry(4.2, 13.5, 4.6), warmStoneMat);
    pylon.position.set(px, 6.75, 0);
    pylon.castShadow = true;
    gateGroup.add(pylon);
    const guardRoom = new THREE.Mesh(new THREE.BoxGeometry(5.6, 4.6, 5.4), warmStoneMat);
    guardRoom.position.set(px + (px < 0 ? -3.4 : 3.4), 2.3, 0);
    gateGroup.add(guardRoom);
  }
  const gateLintel = new THREE.Mesh(new THREE.BoxGeometry(36.8, 3.4, 4.2), warmStoneMat);
  gateLintel.position.set(0, 11.4, 0);
  gateGroup.add(gateLintel);
  const baseGateSignMat = createArabicSignMaterial(
    1024,
    256,
    '#1c1917',
    '#facc15',
    'قاعدة الجيش العراقي',
    'IRAQI ARMY BASE • RESTRICTED ACCESS',
    1.05,
  );
  const gateSignN = new THREE.Mesh(new THREE.BoxGeometry(28.0, 2.5, 0.25), baseGateSignMat);
  gateSignN.position.set(0, 11.4, -2.2);
  gateGroup.add(gateSignN);
  foothillsGroup.add(gateGroup);
  group.add(foothillsGroup);

  let lastLedToggle = -1;
  const update = (timeSec: number, isTwilightOrNight: boolean) => {
    const phase = getTrafficSignalPhaseAtTime(timeSec);
    nsRedMat.emissiveIntensity = phase.nsColor === 'red' ? 2.1 : 0.08;
    nsYellowMat.emissiveIntensity = phase.nsColor === 'yellow' ? 2.1 : 0.08;
    nsGreenMat.emissiveIntensity = phase.nsColor === 'green' ? 2.1 : 0.08;
    ewRedMat.emissiveIntensity = phase.ewColor === 'red' ? 2.1 : 0.08;
    ewYellowMat.emissiveIntensity = phase.ewColor === 'yellow' ? 2.1 : 0.08;
    ewGreenMat.emissiveIntensity = phase.ewColor === 'green' ? 2.1 : 0.08;

    // Subtle shimmering Park fountain water jet & fairy-light sparkle
    fJetRing.scale.setScalar(0.92 + Math.sin(timeSec * 4.5) * 0.1);
    fairyGlowMat.emissiveIntensity = isTwilightOrNight ? 2.1 + Math.sin(timeSec * 3.0) * 0.25 : 0.35;
    warmGlassGlowMat.emissiveIntensity = isTwilightOrNight ? 1.4 : 0.45;
    mastBeacon.visible = Math.sin(timeSec * 3.5) > 0;

    const ledStep = Math.floor(timeSec * 0.25);
    if (ledStep !== lastLedToggle) {
      lastLedToggle = ledStep;
      drawLedBillboard(ledStep % 2);
    }
  };

  return { group, update };
}
