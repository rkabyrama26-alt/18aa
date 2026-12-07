import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { getPhotorealisticCharacterCache } from './humanCharacters';
import { getSharedPbrNormals } from './pbrMaterials';
import {
  TRAFFIC_SIGNAL_INTERSECTIONS,
  getTrafficSignalPhaseAtTime,
  stepHumanGaitBiomechanics,
  type HumanGaitPose,
} from './rules';

export type TrafficVehicleClass =
  | 'sedan'
  | 'luxury'
  | 'sports'
  | 'taxi'
  | 'bus'
  | 'ambulance'
  | 'firetruck'
  | 'truck';

export interface PolicePatrolWaypoint {
  x: number;
  z: number;
}

export interface PoliceCruiserUnit {
  id: number;
  isPatrolling: boolean;
  lod: THREE.LOD;
  wheels: THREE.Object3D[];
  redStrobe: THREE.Mesh;
  blueStrobe: THREE.Mesh;
  redMat: THREE.MeshStandardMaterial;
  blueMat: THREE.MeshStandardMaterial;
  waypoints: PolicePatrolWaypoint[];
  wpIndex: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  targetSpeed: number;
  wheelSpin: number;
  flashPhase: number;
}

export interface PoliceOfficerUnit {
  id: number;
  isPatrolling: boolean;
  wearsCap: boolean;
  hasGoggles: boolean;
  skinTintIdx: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  homeX: number;
  homeZ: number;
  patrolEndX: number;
  patrolEndZ: number;
  toEnd: boolean;
  pauseTimer: number;
  speed: number;
  walkPhase: number;
  phaseOffset: number;
}

export const IRAQI_POLICE_PATROL_ROUTES: ReadonlyArray<ReadonlyArray<PolicePatrolWaypoint>> = [
  // Route 0: Full Continuous Grand Baghdad Boulevard Loop (North to South Downtown)
  [
    { x: 3.4, z: 162 },
    { x: 3.4, z: -184 },
    { x: -3.4, z: -184 },
    { x: -3.4, z: 162 },
  ],
  // Route 1: Inner Commercial District Loop (x = -52.8 .. 52.8, z = -120 .. -20)
  [
    { x: 52.8, z: -20.8 },
    { x: 52.8, z: -120.8 },
    { x: -52.8, z: -127.2 },
    { x: -52.8, z: -27.2 },
  ],
  // Route 2: South Residential & Boulevard Loop (x = -52.8 .. 52.8, z = 10 .. 166)
  [
    { x: 52.8, z: 166.8 },
    { x: 52.8, z: 9.2 },
    { x: -52.8, z: 2.8 },
    { x: -52.8, z: 173.2 },
  ],
  // Route 3: West Baghdad Avenue Patrol (x = -124.8 .. -59.2, z = -180 .. 82)
  [
    { x: -59.2, z: 82 },
    { x: -59.2, z: -180 },
    { x: -131.2, z: -180 },
    { x: -131.2, z: 82 },
  ],
  // Route 4: Northern Government & Embassy Perimeter Ring (x = -124.8 .. 52.8, z = -256 .. -120)
  [
    { x: 52.8, z: -120.8 },
    { x: 52.8, z: -256.8 },
    { x: -131.2, z: -263.2 },
    { x: -131.2, z: -127.2 },
  ],
  // Route 5: Cross-City Arterial Loop (z = -68.8 .. 89.2, x = -186 .. 52.8)
  [
    { x: 52.8, z: 89.2 },
    { x: 52.8, z: -68.8 },
    { x: -186.8, z: -75.2 },
    { x: -186.8, z: 82.8 },
  ],
];

export const IRAQI_POLICE_PARKED_BAYS: ReadonlyArray<{ x: number; z: number; yaw: number }> = [
  { x: 16.5, z: -6.5, yaw: Math.PI * 0.5 },
  { x: -13.5, z: -56.5, yaw: -Math.PI * 0.5 },
  { x: -68.5, z: -62.5, yaw: Math.PI },
  { x: 66.5, z: 68.5, yaw: 0 },
];

export const IRAQI_POLICE_OFFICER_POSTS: ReadonlyArray<{
  x: number;
  z: number;
  yaw: number;
  patrolEndX?: number;
  patrolEndZ?: number;
}> = [
  // Sidewalk beats along Central Baghdad Boulevard (clear of x=±6.75 lanes and buildings)
  { x: 9.2, z: -12, yaw: 0, patrolEndX: 9.2, patrolEndZ: -58 },
  { x: -9.2, z: -12, yaw: 0, patrolEndX: -9.2, patrolEndZ: -58 },
  { x: 9.2, z: -84, yaw: Math.PI, patrolEndX: 9.2, patrolEndZ: -116 },
  { x: -9.2, z: -84, yaw: Math.PI, patrolEndX: -9.2, patrolEndZ: -116 },
  { x: 9.2, z: 76, yaw: Math.PI, patrolEndX: 9.2, patrolEndZ: 15 },
  { x: -9.2, z: 76, yaw: Math.PI, patrolEndX: -9.2, patrolEndZ: 15 },
  { x: 9.2, z: 148, yaw: 0, patrolEndX: 9.2, patrolEndZ: 96 },
  { x: -9.2, z: 148, yaw: 0, patrolEndX: -9.2, patrolEndZ: 96 },
  // East & West Avenue sidewalk beats (outside curb width ±5.25 -> ±7.8)
  { x: 63.4, z: -14, yaw: Math.PI, patrolEndX: 63.4, patrolEndZ: -64 },
  { x: 48.6, z: -14, yaw: Math.PI, patrolEndX: 48.6, patrolEndZ: -64 },
  { x: -63.4, z: -14, yaw: Math.PI, patrolEndX: -63.4, patrolEndZ: -64 },
  { x: -48.6, z: -14, yaw: Math.PI, patrolEndX: -48.6, patrolEndZ: -64 },
  { x: 63.4, z: 76, yaw: 0, patrolEndX: 63.4, patrolEndZ: 20 },
  { x: -63.4, z: 76, yaw: 0, patrolEndX: -63.4, patrolEndZ: 20 },
  { x: -120.6, z: -14, yaw: Math.PI, patrolEndX: -120.6, patrolEndZ: -64 },
  { x: -120.6, z: 76, yaw: 0, patrolEndX: -120.6, patrolEndZ: 16 },
  // East-West Street sidewalk beats
  { x: 14, z: -31.8, yaw: Math.PI * 0.5, patrolEndX: 48, patrolEndZ: -31.8 },
  { x: -14, z: -31.8, yaw: -Math.PI * 0.5, patrolEndX: -48, patrolEndZ: -31.8 },
  { x: 14, z: -79.8, yaw: Math.PI * 0.5, patrolEndX: 48, patrolEndZ: -79.8 },
  { x: -14, z: -79.8, yaw: -Math.PI * 0.5, patrolEndX: -48, patrolEndZ: -79.8 },
  { x: 14, z: 77.2, yaw: Math.PI * 0.5, patrolEndX: 48, patrolEndZ: 77.2 },
  { x: -14, z: 77.2, yaw: -Math.PI * 0.5, patrolEndX: -48, patrolEndZ: 77.2 },
  { x: 14, z: 162.2, yaw: Math.PI * 0.5, patrolEndX: 48, patrolEndZ: 162.2 },
  { x: -14, z: 162.2, yaw: -Math.PI * 0.5, patrolEndX: -48, patrolEndZ: 162.2 },
  // Stationary intersection & precinct sentry pairs (cleanly beside bays/corners)
  { x: 13.0, z: -4.2, yaw: -Math.PI * 0.25 },
  { x: 20.5, z: -8.6, yaw: -Math.PI * 0.5 },
  { x: -11.0, z: -55.0, yaw: Math.PI * 0.25 },
  { x: -16.5, z: -59.5, yaw: Math.PI * 0.5 },
  { x: -64.2, z: -63.5, yaw: 0 },
  { x: -71.5, z: -61.5, yaw: Math.PI * 0.5 },
  { x: 64.2, z: 66.5, yaw: Math.PI },
  { x: 69.8, z: 70.5, yaw: -Math.PI * 0.5 },
  { x: 9.2, z: -15.5, yaw: -Math.PI * 0.5 },
  { x: -9.2, z: -15.5, yaw: Math.PI * 0.5 },
  { x: 9.2, z: -63.5, yaw: -Math.PI * 0.5 },
  { x: -9.2, z: -63.5, yaw: Math.PI * 0.5 },
  { x: 9.2, z: -115.5, yaw: -Math.PI * 0.5 },
  { x: -9.2, z: -115.5, yaw: Math.PI * 0.5 },
  { x: 9.2, z: 94.2, yaw: -Math.PI * 0.5 },
  { x: -9.2, z: 94.2, yaw: Math.PI * 0.5 },
  { x: 48.2, z: -15.5, yaw: Math.PI * 0.5 },
  { x: 63.8, z: -15.5, yaw: -Math.PI * 0.5 },
  { x: -48.2, z: -15.5, yaw: -Math.PI * 0.5 },
  { x: -63.8, z: -15.5, yaw: Math.PI * 0.5 },
  { x: 48.6, z: 77.5, yaw: Math.PI * 0.5 },
  { x: -48.2, z: 94.2, yaw: -Math.PI * 0.5 },
  { x: -120.2, z: -15.5, yaw: -Math.PI * 0.5 },
  { x: -120.2, z: 94.2, yaw: -Math.PI * 0.5 },
];

// Multi-class open-world urban & regional arterial traffic routes (Grand Baghdad Blvd + cross avenues + external highway)
const CIVILIAN_TRAFFIC_ROUTES: ReadonlyArray<ReadonlyArray<PolicePatrolWaypoint>> = [
  // Loop 0: Full Grand Baghdad Boulevard North-South Express Lanes (passes Central Park, Hotel, Hospital, Mall!)
  [
    { x: 3.8, z: 256 },
    { x: 3.8, z: -224 },
    { x: -3.8, z: -224 },
    { x: -3.8, z: 256 },
  ],
  // Loop 1: Downtown Core Loop (Grand Blvd x=1.9 <-> West Ave x=-58.4)
  [
    { x: -58.4, z: -126.4 },
    { x: -58.4, z: 83.6 },
    { x: 1.9, z: 83.6 },
    { x: 1.9, z: -126.4 },
  ],
  // Loop 2: Far North Central Blvd (x=1.9) <-> West Ave (x=-58.4, z=-262..-121)
  [
    { x: -58.4, z: -262.4 },
    { x: -58.4, z: -121.6 },
    { x: 1.9, z: -121.6 },
    { x: 1.9, z: -262.4 },
  ],
  // Loop 3: East Commercial Boulevard & Hospital Avenue Ring (x=53.6..120.4, z=-186..88)
  [
    { x: 53.6, z: -186.4 },
    { x: 53.6, z: 88.4 },
    { x: 120.4, z: 88.4 },
    { x: 120.4, z: -186.4 },
  ],
  // Loop 4: West Baghdad Grand Avenue (x=-130.4..-53.6, z=-186..172)
  [
    { x: -130.4, z: -186.4 },
    { x: -130.4, z: 172.4 },
    { x: -53.6, z: 172.4 },
    { x: -53.6, z: -186.4 },
  ],
  // Loop 5: South Baghdad Residential Ring (x=-58.4..58.4, z=83..262)
  [
    { x: -58.4, z: 83.6 },
    { x: -58.4, z: 262.4 },
    { x: 58.4, z: 262.4 },
    { x: 58.4, z: 83.6 },
  ],
  // Loop 6: West Airport Corridor Ring (x=-192.4..-53.6, z=-74..88)
  [
    { x: -192.4, z: -74.4 },
    { x: -192.4, z: 88.4 },
    { x: -53.6, z: 88.4 },
    { x: -53.6, z: -74.4 },
  ],
  // Loop 7: Grand Baghdad East-West Boulevard (z = 3.2..8.8 across x = -275..+115)
  [
    { x: -275, z: 8.4 },
    { x: 112, z: 8.4 },
    { x: 112, z: 3.4 },
    { x: -275, z: 3.4 },
  ],
  // Loop 8: City-to-Separated-Military-Base Highway Connector (outside downtown z=262..438)
  [
    { x: -192, z: 262.4 },
    { x: -192, z: 438 },
    { x: 52, z: 438 },
    { x: 52, z: 262.4 },
  ],
];

interface CivilianVehicle {
  routeIdx: number;
  waypoints: ReadonlyArray<PolicePatrolWaypoint>;
  wpIndex: number;
  x: number;
  z: number;
  yaw: number;
  speed: number;
  maxSpeed: number;
  vehicleClass: TrafficVehicleClass;
  isTaxi: boolean;
  isSuv: boolean;
  isHeavy: boolean;
  bodyColor: number;
  roofColor: number;
  pitch: number;
  roll: number;
}

function createIraqiPoliceLiveryTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  // Clean Pearl-White Side Door Panel (royal navy covers front & rear fenders separately)
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 512, 256);

  // Subtle lower door body crease & chrome/navy door handles
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(0, 212, 512, 6);
  ctx.fillStyle = '#122e5c';
  ctx.fillRect(184, 52, 34, 11);
  ctx.fillRect(366, 52, 34, 11);

  // Right-side (front door): Teal & Gold Traffic Police Emblem Crest + "المرور"
  ctx.save();
  ctx.translate(128, 122);
  ctx.fillStyle = '#0d9488';
  ctx.beginPath();
  ctx.moveTo(0, -44);
  ctx.lineTo(36, -24);
  ctx.lineTo(32, 20);
  ctx.lineTo(0, 46);
  ctx.lineTo(-32, 20);
  ctx.lineTo(-36, -24);
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#122e5c';
  ctx.stroke();

  ctx.fillStyle = '#fef08a';
  ctx.beginPath();
  ctx.arc(0, 0, 16, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#122e5c';
  ctx.font = 'bold 14px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('911', 0, 1);
  ctx.restore();

  ctx.fillStyle = '#122e5c';
  ctx.font = 'bold 26px "Noto Kufi Arabic", "Cairo", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('المرور', 128, 198);

  // Left-side (rear door): Bold "مرور / TRAFFIC POLICE / المرور"
  ctx.fillStyle = '#0f2342';
  ctx.font = 'bold 54px "Noto Kufi Arabic", "Cairo", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('مرور', 332, 108);

  ctx.fillStyle = '#122e5c';
  ctx.font = 'bold 26px system-ui, sans-serif';
  ctx.fillText('TRAFFIC POLICE', 332, 150);

  ctx.fillStyle = '#1e3a8a';
  ctx.font = 'bold 24px "Noto Kufi Arabic", "Cairo", sans-serif';
  ctx.fillText('المرور', 332, 192);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createPoliceShirtTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  // Crisp Traffic Police Powder-Blue Uniform Shirt (matches reference photo)
  ctx.fillStyle = '#87bae0';
  ctx.fillRect(0, 0, 256, 256);

  // Fine crisp cotton-poly dress shirt weave
  for (let y = 0; y < 256; y += 6) {
    ctx.fillStyle = y % 12 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(18,46,92,0.035)';
    ctx.fillRect(0, y, 256, 2);
  }
  for (let x = 0; x < 256; x += 6) {
    ctx.fillStyle = x % 12 === 0 ? 'rgba(255,255,255,0.045)' : 'rgba(18,46,92,0.03)';
    ctx.fillRect(x, 0, 2, 256);
  }

  // Subtle vertical placket & chest pocket stitching
  ctx.fillStyle = 'rgba(18,46,92,0.12)';
  ctx.fillRect(123, 0, 10, 256);
  ctx.strokeStyle = 'rgba(18,46,92,0.16)';
  ctx.lineWidth = 2;
  ctx.strokeRect(48, 86, 48, 52);
  ctx.strokeRect(160, 86, 48, 52);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function create5SpokeAlloyRimGeometry(radius: number, width: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // Outer bright rim lip + recessed inner barrel + center cap
  parts.push(
    new THREE.CylinderGeometry(radius, radius, width * 0.42, 16)
      .rotateZ(Math.PI * 0.5)
      .translate(0.03, 0, 0)
      .toNonIndexed(),
    new THREE.CylinderGeometry(radius, radius, width * 0.42, 16)
      .rotateZ(Math.PI * 0.5)
      .translate(-0.03, 0, 0)
      .toNonIndexed(),
    new THREE.CylinderGeometry(radius * 0.28, radius * 0.28, width * 1.06, 10)
      .rotateZ(Math.PI * 0.5)
      .toNonIndexed(),
  );
  // 5 radial spokes on both outer faces
  for (let s = 0; s < 5; s++) {
    const angle = (s / 5) * Math.PI * 2;
    const cy = Math.cos(angle) * radius * 0.52;
    const cz = Math.sin(angle) * radius * 0.52;
    parts.push(
      new THREE.BoxGeometry(width * 0.98, radius * 0.88, radius * 0.16)
        .rotateX(angle)
        .translate(0, cy * 0.15, cz * 0.15)
        .toNonIndexed(),
    );
  }
  return mergeGeometries(parts, false)!;
}

function createContouredPoliceCruiserGeometry(): {
  navyClipGeo: THREE.BufferGeometry;
  whiteShellGeo: THREE.BufferGeometry;
  glassGeo: THREE.BufferGeometry;
  trimGeo: THREE.BufferGeometry;
  tireGeo: THREE.BufferGeometry;
  rimGeo: THREE.BufferGeometry;
  farGeo: THREE.BufferGeometry;
} {
  // Sleek Dodge Charger-Style Traffic Police Sedan (4.86m long, 1.94m wide, low beltline)
  // Front clip (-Z: x2d ∈ [0.92..2.42]) + Rear quarter/trunk (+Z: x2d ∈ [-2.42..-0.86]) in Royal Navy
  const frontClipShape = new THREE.Shape();
  frontClipShape.moveTo(0.92, 0.28);
  frontClipShape.lineTo(2.38, 0.28);
  frontClipShape.lineTo(2.43, 0.56);
  frontClipShape.lineTo(2.28, 0.82);
  frontClipShape.lineTo(1.28, 0.94);
  frontClipShape.lineTo(0.92, 0.94);
  frontClipShape.closePath();

  const rearClipShape = new THREE.Shape();
  rearClipShape.moveTo(-2.38, 0.29);
  rearClipShape.lineTo(-0.86, 0.29);
  rearClipShape.lineTo(-0.86, 0.96);
  rearClipShape.lineTo(-1.76, 0.99);
  rearClipShape.lineTo(-2.34, 0.92);
  rearClipShape.lineTo(-2.42, 0.6);
  rearClipShape.closePath();

  const frontClipGeo = new THREE.ExtrudeGeometry(frontClipShape, {
    depth: 1.9,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.04,
    bevelSegments: 2,
  })
    .rotateY(Math.PI * 0.5)
    .translate(-0.95, 0, 0)
    .toNonIndexed();

  const rearClipGeo = new THREE.ExtrudeGeometry(rearClipShape, {
    depth: 1.9,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.04,
    bevelSegments: 2,
  })
    .rotateY(Math.PI * 0.5)
    .translate(-0.95, 0, 0)
    .toNonIndexed();

  const navyClipGeo = mergeGeometries([frontClipGeo, rearClipGeo], false)!;

  // Pearl-White Center Doors + Rocker + Sloped Fastback Roof Shell
  const midDoorShape = new THREE.Shape();
  midDoorShape.moveTo(-0.90, 0.29);
  midDoorShape.lineTo(0.95, 0.29);
  midDoorShape.lineTo(0.95, 0.95);
  midDoorShape.lineTo(-0.90, 0.96);
  midDoorShape.closePath();
  const midDoorGeo = new THREE.ExtrudeGeometry(midDoorShape, {
    depth: 1.9,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.035,
    bevelSegments: 2,
  })
    .rotateY(Math.PI * 0.5)
    .translate(-0.95, 0, 0)
    .toNonIndexed();

  const cabShape = new THREE.Shape();
  cabShape.moveTo(-1.74, 0.95);
  cabShape.lineTo(1.16, 0.94);
  cabShape.lineTo(0.56, 1.44);
  cabShape.lineTo(-1.12, 1.44);
  cabShape.closePath();
  const cabGeo = new THREE.ExtrudeGeometry(cabShape, {
    depth: 1.62,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.04,
    bevelSegments: 2,
  })
    .rotateY(Math.PI * 0.5)
    .translate(-0.81, 0, 0)
    .toNonIndexed();

  const whiteShellGeo = mergeGeometries([midDoorGeo, cabGeo], false)!;

  // Tinted Fastback Cabin Glass Wrap
  const glassShape = new THREE.Shape();
  glassShape.moveTo(-1.66, 0.99);
  glassShape.lineTo(1.08, 0.98);
  glassShape.lineTo(0.54, 1.39);
  glassShape.lineTo(-1.08, 1.39);
  glassShape.closePath();
  const glassGeo = new THREE.ExtrudeGeometry(glassShape, {
    depth: 1.66,
    bevelEnabled: false,
  })
    .rotateY(Math.PI * 0.5)
    .translate(-0.83, 0, 0);

  // Aggressive Front Grille, Chin Splitter, Side Mirrors, Rear Diffuser, & Slim Roof Lightbar Rail
  const trimGeo = mergeGeometries([
    new THREE.BoxGeometry(1.48, 0.24, 0.14).translate(0, 0.64, -2.42).toNonIndexed(),
    new THREE.BoxGeometry(1.94, 0.12, 0.22).translate(0, 0.34, -2.38).toNonIndexed(),
    new THREE.BoxGeometry(1.94, 0.14, 0.22).translate(0, 0.36, 2.38).toNonIndexed(),
    new THREE.BoxGeometry(0.2, 0.11, 0.14).translate(-0.98, 1.0, -0.78).toNonIndexed(),
    new THREE.BoxGeometry(0.2, 0.11, 0.14).translate(0.98, 1.0, -0.78).toNonIndexed(),
    new THREE.BoxGeometry(1.36, 0.045, 0.24).translate(0, 1.48, -0.22).toNonIndexed(),
  ], false)!;

  const tireGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.24, 16).rotateZ(Math.PI * 0.5);
  const rimGeo = create5SpokeAlloyRimGeometry(0.24, 0.26);

  const farGeo = mergeGeometries([
    new THREE.BoxGeometry(1.92, 0.56, 4.78).translate(0, 0.62, 0).toNonIndexed(),
    new THREE.CylinderGeometry(0.76, 0.88, 0.48, 8).scale(1.0, 1.0, 1.75).translate(0, 1.14, 0.12).toNonIndexed(),
  ], false)!;

  return { navyClipGeo, whiteShellGeo, glassGeo, trimGeo, tireGeo, rimGeo, farGeo };
}

function createCivilianSedanGeometries(): {
  bodyGeo: THREE.BufferGeometry;
  roofGeo: THREE.BufferGeometry;
  glassGeo: THREE.BufferGeometry;
  trimGeo: THREE.BufferGeometry;
  rimGeo: THREE.BufferGeometry;
  lightsGeo: THREE.BufferGeometry;
  taxiSignGeo: THREE.BufferGeometry;
} {
  // Sleek Modern Camry-Style Fastback Sedan (4.76m long, 1.88m wide)
  const hullShape = new THREE.Shape();
  hullShape.moveTo(-2.34, 0.27);
  hullShape.lineTo(2.34, 0.27);
  hullShape.lineTo(2.39, 0.54);
  hullShape.lineTo(2.22, 0.8);
  hullShape.lineTo(1.22, 0.92);
  hullShape.lineTo(-1.68, 0.96);
  hullShape.lineTo(-2.28, 0.9);
  hullShape.lineTo(-2.36, 0.58);
  hullShape.closePath();
  const bodyGeo = new THREE.ExtrudeGeometry(hullShape, {
    depth: 1.84,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.04,
    bevelSegments: 2,
  })
    .rotateY(Math.PI * 0.5)
    .translate(-0.92, 0, 0)
    .toNonIndexed();

  // Separate Upper Roof & Pillars (so Baghdad Taxis get terracotta-orange roofs cleanly!)
  const roofShape = new THREE.Shape();
  roofShape.moveTo(-1.72, 0.93);
  roofShape.lineTo(1.14, 0.92);
  roofShape.lineTo(0.56, 1.42);
  roofShape.lineTo(-1.14, 1.42);
  roofShape.closePath();
  const roofGeo = new THREE.ExtrudeGeometry(roofShape, {
    depth: 1.56,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.035,
    bevelSegments: 2,
  })
    .rotateY(Math.PI * 0.5)
    .translate(-0.78, 0, 0)
    .toNonIndexed();

  const glassShape = new THREE.Shape();
  glassShape.moveTo(-1.64, 0.97);
  glassShape.lineTo(1.06, 0.96);
  glassShape.lineTo(0.54, 1.37);
  glassShape.lineTo(-1.08, 1.37);
  glassShape.closePath();
  const glassGeo = new THREE.ExtrudeGeometry(glassShape, {
    depth: 1.6,
    bevelEnabled: false,
  })
    .rotateY(Math.PI * 0.5)
    .translate(-0.8, 0, 0)
    .toNonIndexed();

  const wheelCoords: Array<[number, number, number]> = [
    [-0.91, 0.35, -1.42],
    [0.91, 0.35, -1.42],
    [-0.91, 0.35, 1.42],
    [0.91, 0.35, 1.42],
  ];
  const baseTire = new THREE.CylinderGeometry(0.35, 0.35, 0.22, 12).rotateZ(Math.PI * 0.5).toNonIndexed();
  const trimParts: THREE.BufferGeometry[] = [
    new THREE.BoxGeometry(1.36, 0.22, 0.12).translate(0, 0.6, -2.38).toNonIndexed(),
    new THREE.BoxGeometry(1.86, 0.11, 0.18).translate(0, 0.32, -2.35).toNonIndexed(),
    new THREE.BoxGeometry(1.86, 0.12, 0.18).translate(0, 0.34, 2.35).toNonIndexed(),
    new THREE.BoxGeometry(0.18, 0.1, 0.12).translate(-0.96, 0.98, -0.74).toNonIndexed(),
    new THREE.BoxGeometry(0.18, 0.1, 0.12).translate(0.96, 0.98, -0.74).toNonIndexed(),
  ];
  const rimParts: THREE.BufferGeometry[] = [];
  const baseRim = create5SpokeAlloyRimGeometry(0.23, 0.24);
  for (const [wx, wy, wz] of wheelCoords) {
    trimParts.push(baseTire.clone().translate(wx, wy, wz));
    rimParts.push(baseRim.clone().translate(wx, wy, wz));
  }
  const trimGeo = mergeGeometries(trimParts, false)!;
  const rimGeo = mergeGeometries(rimParts, false)!;

  // Front Warm-White LED Headlights + Rear Crimson LED Taillights (1 draw call via vertex colors)
  const paintLightPart = (geo: THREE.BufferGeometry, r: number, g: number, b: number) => {
    const count = geo.attributes.position.count;
    const colors = new Float32Array(count * 3);
    for (let k = 0; k < count; k++) {
      colors[k * 3] = r;
      colors[k * 3 + 1] = g;
      colors[k * 3 + 2] = b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geo;
  };
  const lightsGeo = mergeGeometries([
    paintLightPart(new THREE.BoxGeometry(0.3, 0.09, 0.06).translate(-0.62, 0.68, -2.38).toNonIndexed(), 1.25, 1.22, 1.08),
    paintLightPart(new THREE.BoxGeometry(0.3, 0.09, 0.06).translate(0.62, 0.68, -2.38).toNonIndexed(), 1.25, 1.22, 1.08),
    paintLightPart(new THREE.BoxGeometry(0.42, 0.09, 0.06).translate(-0.6, 0.78, 2.36).toNonIndexed(), 1.25, 0.14, 0.14),
    paintLightPart(new THREE.BoxGeometry(0.42, 0.09, 0.06).translate(0.6, 0.78, 2.36).toNonIndexed(), 1.25, 0.14, 0.14),
  ], false)!;

  const taxiSignGeo = new THREE.BoxGeometry(0.46, 0.14, 0.22).translate(0, 1.52, -0.18);

  return { bodyGeo, roofGeo, glassGeo, trimGeo, rimGeo, lightsGeo, taxiSignGeo };
}

function createHeavyTransitVehicleGeometries(): {
  heavyBodyGeo: THREE.BufferGeometry;
  heavyGlassGeo: THREE.BufferGeometry;
  heavyTrimGeo: THREE.BufferGeometry;
  heavyLightsGeo: THREE.BufferGeometry;
  heavyRoofAccentGeo: THREE.BufferGeometry;
} {
  // Full-Size Urban Coach / Bus / Emergency Box Chassis (8.6m long, 2.45m wide, 2.95m tall)
  const bodyShape = new THREE.Shape();
  bodyShape.moveTo(-4.2, 0.42);
  bodyShape.lineTo(4.2, 0.42);
  bodyShape.lineTo(4.25, 2.85);
  bodyShape.lineTo(4.0, 2.98);
  bodyShape.lineTo(-3.95, 2.98);
  bodyShape.lineTo(-4.28, 2.65);
  bodyShape.lineTo(-4.32, 0.72);
  bodyShape.closePath();
  const heavyBodyGeo = new THREE.ExtrudeGeometry(bodyShape, {
    depth: 2.38,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.05,
    bevelSegments: 2,
  })
    .rotateY(Math.PI * 0.5)
    .translate(-1.19, 0, 0)
    .toNonIndexed();

  // Panoramic Side & Windshield Glass Windows
  const heavyGlassGeo = mergeGeometries([
    new THREE.BoxGeometry(2.42, 1.15, 7.6).translate(0, 2.02, 0.08).toNonIndexed(),
    new THREE.BoxGeometry(2.16, 1.28, 0.12).translate(0, 1.98, -4.28).toNonIndexed(),
  ], false)!;

  const wheelCoords: Array<[number, number, number]> = [
    [-1.16, 0.48, -2.55],
    [1.16, 0.48, -2.55],
    [-1.16, 0.48, 2.45],
    [1.16, 0.48, 2.45],
  ];
  const baseTire = new THREE.CylinderGeometry(0.48, 0.48, 0.3, 14).rotateZ(Math.PI * 0.5).toNonIndexed();
  const trimParts: THREE.BufferGeometry[] = [
    new THREE.BoxGeometry(2.44, 0.24, 0.24).translate(0, 0.44, -4.32).toNonIndexed(),
    new THREE.BoxGeometry(2.44, 0.24, 0.24).translate(0, 0.44, 4.3).toNonIndexed(),
  ];
  for (const [wx, wy, wz] of wheelCoords) {
    trimParts.push(baseTire.clone().translate(wx, wy, wz));
  }
  const heavyTrimGeo = mergeGeometries(trimParts, false)!;

  const paintLight = (geo: THREE.BufferGeometry, r: number, g: number, b: number) => {
    const count = geo.attributes.position.count;
    const colors = new Float32Array(count * 3);
    for (let k = 0; k < count; k++) {
      colors[k * 3] = r;
      colors[k * 3 + 1] = g;
      colors[k * 3 + 2] = b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geo;
  };
  const heavyLightsGeo = mergeGeometries([
    paintLight(new THREE.BoxGeometry(0.36, 0.16, 0.08).translate(-0.82, 0.78, -4.34).toNonIndexed(), 1.3, 1.25, 1.08),
    paintLight(new THREE.BoxGeometry(0.36, 0.16, 0.08).translate(0.82, 0.78, -4.34).toNonIndexed(), 1.3, 1.25, 1.08),
    paintLight(new THREE.BoxGeometry(1.45, 0.22, 0.08).translate(0, 2.74, -4.25).toNonIndexed(), 1.35, 0.95, 0.18), // Glowing Arabic "بغداد" route header
    paintLight(new THREE.BoxGeometry(0.36, 0.24, 0.08).translate(-0.88, 0.96, 4.3).toNonIndexed(), 1.35, 0.14, 0.14),
    paintLight(new THREE.BoxGeometry(0.36, 0.24, 0.08).translate(0.88, 0.96, 4.3).toNonIndexed(), 1.35, 0.14, 0.14),
  ], false)!;

  const heavyRoofAccentGeo = new THREE.BoxGeometry(1.45, 0.18, 1.9).translate(0, 3.08, -1.2);
  return { heavyBodyGeo, heavyGlassGeo, heavyTrimGeo, heavyLightsGeo, heavyRoofAccentGeo };
}

export class IraqPoliceSystem {
  readonly root = new THREE.Group();
  readonly cruisers: PoliceCruiserUnit[] = [];
  readonly officers: PoliceOfficerUnit[] = [];
  private readonly civilianCars: CivilianVehicle[] = [];

  private bodyInst!: THREE.InstancedMesh;
  private vestInst!: THREE.InstancedMesh;
  private skinInst0!: THREE.InstancedMesh;
  private skinInst1!: THREE.InstancedMesh;
  private skinInst2!: THREE.InstancedMesh;
  private gogglesInst!: THREE.InstancedMesh;
  private capInst!: THREE.InstancedMesh;
  private helmInst!: THREE.InstancedMesh;
  private leftLegInst!: THREE.InstancedMesh;
  private rightLegInst!: THREE.InstancedMesh;
  private badgeInst!: THREE.InstancedMesh;
  private farBodyInst!: THREE.InstancedMesh;
  private farHelmInst!: THREE.InstancedMesh;

  // GPU-Instanced Multi-Class Civilian & Transit Traffic Meshes
  private civBodyInst!: THREE.InstancedMesh;
  private civRoofInst!: THREE.InstancedMesh;
  private civGlassInst!: THREE.InstancedMesh;
  private civTrimInst!: THREE.InstancedMesh;
  private civRimInst!: THREE.InstancedMesh;
  private civLightsInst!: THREE.InstancedMesh;
  private civTaxiSignInst!: THREE.InstancedMesh;
  private heavyBodyInst!: THREE.InstancedMesh;
  private heavyGlassInst!: THREE.InstancedMesh;
  private heavyTrimInst!: THREE.InstancedMesh;
  private heavyLightsInst!: THREE.InstancedMesh;
  private heavyRoofAccentInst!: THREE.InstancedMesh;
  private headlightPoolInst!: THREE.InstancedMesh;

  private readonly _dummy = new THREE.Object3D();
  private readonly _legDummy = new THREE.Object3D();
  private readonly _carDummy = new THREE.Object3D();
  private readonly _color = new THREE.Color();
  private readonly _gaitPose: HumanGaitPose = {
    hipBobY: 0,
    torsoLeanX: 0,
    torsoTwistY: 0,
    torsoRollZ: 0,
    leftLegX: 0,
    rightLegX: 0,
    headScanY: 0,
    headNodX: 0,
  };
  private readonly _lookDir = new THREE.Vector3();
  private readonly _skinTints = [0xffffff, 0xf2dac4, 0xe8c5a6, 0xd4a987, 0xf8e4d0, 0xc99c7b];

  constructor(private readonly scene: THREE.Scene) {
    this.buildCruisers();
    this.buildOfficers();
    this.buildCivilianTraffic();
    this.scene.add(this.root);
  }

  private buildCruisers(): void {
    const pbr = getSharedPbrNormals();
    const liveryTex = createIraqiPoliceLiveryTexture();
    const { navyClipGeo, whiteShellGeo, glassGeo, trimGeo, tireGeo, rimGeo, farGeo } =
      createContouredPoliceCruiserGeometry();

    const navyMat = new THREE.MeshPhysicalMaterial({
      color: 0x122e5c,
      roughness: 0.22,
      metalness: 0.42,
      clearcoat: 0.92,
      clearcoatRoughness: 0.08,
    });
    const whitePaintMat = new THREE.MeshPhysicalMaterial({
      color: 0xf8fafc,
      roughness: 0.24,
      metalness: 0.16,
      clearcoat: 0.9,
      clearcoatRoughness: 0.09,
    });
    const whiteLiveryMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: liveryTex,
      roughness: 0.26,
      metalness: 0.12,
      clearcoat: 0.85,
      clearcoatRoughness: 0.1,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x0b1524,
      roughness: 0.07,
      metalness: 0.74,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0x181c22,
      normalMap: pbr.metalBrushedNormal,
      roughness: 0.42,
      metalness: 0.75,
    });
    const tireMat = new THREE.MeshStandardMaterial({
      color: 0x1e232a,
      normalMap: pbr.tireTreadNormal,
      roughness: 0.74,
      metalness: 0.18,
    });
    const alloyRimMat = new THREE.MeshStandardMaterial({
      color: 0xdde3ec,
      roughness: 0.22,
      metalness: 0.86,
    });
    const headlightMat = new THREE.MeshStandardMaterial({
      color: 0xfefce8,
      emissive: 0xfef3c7,
      emissiveIntensity: 1.25,
      roughness: 0.15,
    });
    const taillightMat = new THREE.MeshStandardMaterial({
      color: 0x991b1b,
      emissive: 0xef4444,
      emissiveIntensity: 1.05,
      roughness: 0.2,
    });

    const wheelCoords: Array<[number, number, number]> = [
      [-0.93, 0.36, -1.46],
      [0.93, 0.36, -1.46],
      [-0.93, 0.36, 1.44],
      [0.93, 0.36, 1.44],
    ];
    const strobeGeo = new THREE.BoxGeometry(0.54, 0.085, 0.2);
    const headLampGeo = new THREE.BoxGeometry(0.32, 0.1, 0.06);
    const tailBarGeo = new THREE.BoxGeometry(1.62, 0.09, 0.06);

    const createCruiserUnit = (
      id: number,
      isPatrolling: boolean,
      startX: number,
      startZ: number,
      startYaw: number,
      waypoints: PolicePatrolWaypoint[],
    ) => {
      const lod = new THREE.LOD();
      const hi = new THREE.Group();

      const navyClipMesh = new THREE.Mesh(navyClipGeo, navyMat);
      navyClipMesh.castShadow = true;
      navyClipMesh.receiveShadow = true;
      hi.add(navyClipMesh);

      const whiteShellMesh = new THREE.Mesh(whiteShellGeo, whitePaintMat);
      whiteShellMesh.castShadow = true;
      whiteShellMesh.receiveShadow = true;
      hi.add(whiteShellMesh);

      // Crisp Side Livery Door Panels ("مرور / TRAFFIC POLICE / المرور" + Shield)
      const doorPlaneGeo = new THREE.PlaneGeometry(1.74, 0.58);
      const leftDoorSign = new THREE.Mesh(doorPlaneGeo, whiteLiveryMat);
      leftDoorSign.position.set(-1.005, 0.65, 0.02);
      leftDoorSign.rotation.y = -Math.PI * 0.5;
      hi.add(leftDoorSign);
      const rightDoorSign = new THREE.Mesh(doorPlaneGeo, whiteLiveryMat);
      rightDoorSign.position.set(1.005, 0.65, 0.02);
      rightDoorSign.rotation.y = Math.PI * 0.5;
      hi.add(rightDoorSign);

      hi.add(new THREE.Mesh(glassGeo, glassMat));
      hi.add(new THREE.Mesh(trimGeo, trimMat));

      for (const hx of [-0.64, 0.64]) {
        const hl = new THREE.Mesh(headLampGeo, headlightMat);
        hl.position.set(hx, 0.66, -2.41);
        hi.add(hl);
      }
      const tailBar = new THREE.Mesh(tailBarGeo, taillightMat);
      tailBar.position.set(0, 0.78, 2.41);
      hi.add(tailBar);

      const redMat = new THREE.MeshStandardMaterial({
        color: 0xdc2626,
        emissive: 0xef4444,
        emissiveIntensity: 1.6,
        roughness: 0.18,
      });
      const blueMat = new THREE.MeshStandardMaterial({
        color: 0x2563eb,
        emissive: 0x3b82f6,
        emissiveIntensity: 1.6,
        roughness: 0.18,
      });
      const redStrobe = new THREE.Mesh(strobeGeo, redMat);
      redStrobe.position.set(-0.33, 1.54, -0.22);
      hi.add(redStrobe);
      const blueStrobe = new THREE.Mesh(strobeGeo, blueMat);
      blueStrobe.position.set(0.33, 1.54, -0.22);
      hi.add(blueStrobe);

      const wheels: THREE.Object3D[] = [];
      for (const [wx, wy, wz] of wheelCoords) {
        const wGroup = new THREE.Group();
        wGroup.position.set(wx, wy, wz);
        wGroup.add(new THREE.Mesh(tireGeo, tireMat));
        wGroup.add(new THREE.Mesh(rimGeo, alloyRimMat));
        hi.add(wGroup);
        wheels.push(wGroup);
      }

      const lo = new THREE.Mesh(farGeo, navyMat);
      lod.addLevel(hi, 0);
      lod.addLevel(lo, 108);
      lod.position.set(startX, 0.04, startZ);
      lod.rotation.y = startYaw;
      lod.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          obj.frustumCulled = true;
        }
      });
      this.root.add(lod);

      this.cruisers.push({
        id,
        isPatrolling,
        lod,
        wheels,
        redStrobe,
        blueStrobe,
        redMat,
        blueMat,
        waypoints,
        wpIndex: 1 % Math.max(1, waypoints.length),
        x: startX,
        y: 0.04,
        z: startZ,
        yaw: startYaw,
        speed: isPatrolling ? 9.5 : 0,
        targetSpeed: isPatrolling ? 10.5 : 0,
        wheelSpin: 0,
        flashPhase: id * 1.15,
      });
    };

    IRAQI_POLICE_PATROL_ROUTES.forEach((route, idx) => {
      const p0 = route[0];
      const p1 = route[1];
      const yaw = Math.atan2(-(p1.x - p0.x), -(p1.z - p0.z));
      createCruiserUnit(idx, true, p0.x, p0.z, yaw, [...route]);
    });

    IRAQI_POLICE_PARKED_BAYS.forEach((bay, idx) => {
      createCruiserUnit(100 + idx, false, bay.x, bay.z, bay.yaw, []);
    });
  }

  private buildOfficers(): void {
    const pCache = getPhotorealisticCharacterCache();
    const pbr = getSharedPbrNormals();
    const shirtTex = createPoliceShirtTexture();

    const maxOfficers = IRAQI_POLICE_OFFICER_POSTS.length;

    // Unified 1.92m Humanoid Traffic Police Geometry
    const armL = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.22, 1.24, 0.0),
      new THREE.Vector3(-0.23, 1.13, -0.04),
      new THREE.Vector3(-0.21, 0.98, -0.07),
      new THREE.Vector3(-0.18, 0.85, -0.09),
    ]);
    const armR = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.22, 1.24, 0.0),
      new THREE.Vector3(0.23, 1.13, -0.04),
      new THREE.Vector3(0.21, 0.98, -0.07),
      new THREE.Vector3(0.18, 0.85, -0.09),
    ]);
    const bodyGeo = mergeGeometries([
      new THREE.CylinderGeometry(0.185, 0.175, 0.12, 12).scale(1.08, 1.0, 0.74).translate(0, 0.78, 0).toNonIndexed(),
      new THREE.CylinderGeometry(0.225, 0.175, 0.56, 12).scale(1.08, 1.0, 0.72).translate(0, 1.05, 0).toNonIndexed(),
      new THREE.SphereGeometry(0.08, 9, 7).translate(-0.22, 1.24, 0).toNonIndexed(),
      new THREE.SphereGeometry(0.08, 9, 7).translate(0.22, 1.24, 0).toNonIndexed(),
      new THREE.TubeGeometry(armL, 10, 0.05, 8, false).toNonIndexed(),
      new THREE.TubeGeometry(armR, 10, 0.05, 8, false).toNonIndexed(),
    ], false)!;

    // Sam Browne Traffic Police Leather Belt + Cross-Strap + Shoulder Epaulettes + Holster & Radio (keeps powder-blue shirt visible!)
    const vestGeo = mergeGeometries([
      new THREE.CylinderGeometry(0.194, 0.198, 0.085, 10).scale(1.09, 1.0, 0.74).translate(0, 0.8, 0).toNonIndexed(),
      new THREE.BoxGeometry(0.048, 0.44, 0.032).rotateZ(0.55).translate(0.0, 1.04, -0.145).toNonIndexed(),
      new THREE.BoxGeometry(0.11, 0.024, 0.055).translate(-0.18, 1.32, 0.0).toNonIndexed(),
      new THREE.BoxGeometry(0.11, 0.024, 0.055).translate(0.18, 1.32, 0.0).toNonIndexed(),
      new THREE.CapsuleGeometry(0.036, 0.09, 4, 6).translate(0.185, 0.72, 0.02).toNonIndexed(),
      new THREE.BoxGeometry(0.052, 0.1, 0.038).translate(-0.13, 1.17, -0.14).toNonIndexed(),
      new THREE.CylinderGeometry(0.006, 0.006, 0.1, 5).translate(-0.145, 1.26, -0.138).toNonIndexed(),
    ], false)!;

    // Skin Head + Nose + Ears + Hands
    const headGeo = pCache.headGeo.clone().rotateY(Math.PI * 0.5).scale(0.95, 0.95, 0.95).translate(0, 1.49, 0);
    const noseGeo = pCache.noseGeo.clone().rotateY(Math.PI).scale(0.95, 0.95, 0.95).translate(0, 1.482, -0.132);
    const skinGeo = mergeGeometries([
      new THREE.CylinderGeometry(0.056, 0.068, 0.11, 8).translate(0, 1.36, 0).toNonIndexed(),
      headGeo.index ? headGeo.toNonIndexed() : headGeo,
      noseGeo.index ? noseGeo.toNonIndexed() : noseGeo,
      new THREE.SphereGeometry(0.02, 5, 4).scale(0.5, 1.2, 0.8).translate(-0.128, 1.486, 0.01).toNonIndexed(),
      new THREE.SphereGeometry(0.02, 5, 4).scale(0.5, 1.2, 0.8).translate(0.128, 1.486, 0.01).toNonIndexed(),
      new THREE.SphereGeometry(0.042, 7, 6).translate(-0.18, 0.82, -0.09).toNonIndexed(),
      new THREE.SphereGeometry(0.042, 7, 6).translate(0.18, 0.82, -0.09).toNonIndexed(),
    ], false)!;

    const gogglesGeo = mergeGeometries([
      new THREE.SphereGeometry(0.028, 8, 6).scale(1.16, 0.82, 0.34).rotateY(-0.14).translate(-0.044, 1.505, -0.136).toNonIndexed(),
      new THREE.SphereGeometry(0.028, 8, 6).scale(1.16, 0.82, 0.34).rotateY(0.14).translate(0.044, 1.505, -0.136).toNonIndexed(),
      new THREE.BoxGeometry(0.026, 0.008, 0.012).translate(0, 1.512, -0.144).toNonIndexed(),
      pCache.mustacheGeo.clone().rotateY(Math.PI).translate(0, 1.448, -0.128).toNonIndexed(),
    ], false)!;

    // Sculpted Peaked Traffic Police Visor Cap + Fitted Hair Crown
    const hairGeo = pCache.hairCrownGeo.clone().rotateY(Math.PI).scale(0.95, 0.95, 0.95).translate(0, 1.505, 0.01);
    const capCrownGeo = pCache.patrolCapGeo.clone().rotateY(Math.PI).scale(1.01, 1.02, 1.01).translate(0, 1.594, 0.004);
    const capGeo = mergeGeometries([
      hairGeo.index ? hairGeo.toNonIndexed() : hairGeo,
      capCrownGeo.index ? capCrownGeo.toNonIndexed() : capCrownGeo,
    ], false)!;

    // Navy Patrol Helmet (50% of officers)
    const helmGeo = mergeGeometries([
      new THREE.SphereGeometry(0.166, 12, 9, 0, Math.PI * 2, 0, Math.PI * 0.6).scale(0.94, 1.0, 1.04).translate(0, 1.515, 0.008).toNonIndexed(),
      new THREE.BoxGeometry(0.048, 0.036, 0.026).translate(0, 1.56, -0.155).toNonIndexed(),
      new THREE.TorusGeometry(0.132, 0.01, 5, 12, Math.PI).rotateX(Math.PI * 0.62).translate(0, 1.45, -0.015).toNonIndexed(),
    ], false)!;

    const badgeGeo = new THREE.BoxGeometry(0.068, 0.072, 0.02).translate(-0.085, 1.14, -0.165);

    const leftLegGeo = mergeGeometries([
      new THREE.CylinderGeometry(0.098, 0.076, 0.68, 10).translate(-0.11, -0.34, 0).toNonIndexed(),
      new THREE.CylinderGeometry(0.076, 0.086, 0.14, 8).translate(-0.11, -0.65, -0.015).toNonIndexed(),
      new THREE.SphereGeometry(0.072, 7, 6).scale(1.0, 0.68, 1.45).translate(-0.11, -0.67, -0.085).toNonIndexed(),
    ], false)!;
    const rightLegGeo = mergeGeometries([
      new THREE.CylinderGeometry(0.098, 0.076, 0.68, 10).translate(0.11, -0.34, 0).toNonIndexed(),
      new THREE.CylinderGeometry(0.076, 0.086, 0.14, 8).translate(0.11, -0.65, -0.015).toNonIndexed(),
      new THREE.SphereGeometry(0.072, 7, 6).scale(1.0, 0.68, 1.45).translate(0.11, -0.67, -0.085).toNonIndexed(),
    ], false)!;

    const farBodyGeo = mergeGeometries([
      new THREE.CylinderGeometry(0.085, 0.072, 0.72, 6).translate(-0.1, 0.36, 0).toNonIndexed(),
      new THREE.CylinderGeometry(0.085, 0.072, 0.72, 6).translate(0.1, 0.36, 0).toNonIndexed(),
      new THREE.CylinderGeometry(0.22, 0.17, 0.58, 7).scale(1.06, 1.0, 0.72).translate(0, 1.02, 0).toNonIndexed(),
      new THREE.SphereGeometry(0.13, 7, 6).translate(0, 1.44, 0).toNonIndexed(),
    ], false)!;
    const farHelmGeo = new THREE.SphereGeometry(0.165, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.65).translate(0, 1.47, 0);

    // Unified 1.92m Humanoid Scale (1.15x)
    const UNIFIED_SCALE = 1.15;
    const HIP_Y = 0.92;
    const LEG_Y_SCALE = HIP_Y / 0.72;
    for (const g of [bodyGeo, vestGeo, skinGeo, gogglesGeo, capGeo, helmGeo, badgeGeo, farBodyGeo, farHelmGeo]) {
      g.scale(UNIFIED_SCALE, UNIFIED_SCALE, UNIFIED_SCALE);
    }
    leftLegGeo.scale(UNIFIED_SCALE, LEG_Y_SCALE, UNIFIED_SCALE);
    rightLegGeo.scale(UNIFIED_SCALE, LEG_Y_SCALE, UNIFIED_SCALE);

    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: shirtTex,
      roughness: 0.72,
      metalness: 0.06,
    });
    const legMat = new THREE.MeshStandardMaterial({
      color: 0x152847,
      roughness: 0.76,
      metalness: 0.08,
    });
    const vestMat = new THREE.MeshStandardMaterial({
      color: 0x14181f,
      normalMap: pbr.armorPlateNormal,
      normalScale: new THREE.Vector2(0.25, 0.25),
      roughness: 0.42,
      metalness: 0.22,
    });
    const capMat = new THREE.MeshPhysicalMaterial({
      color: 0x14294a,
      roughness: 0.58,
      sheen: 0.38,
      sheenRoughness: 0.48,
    });
    const helmMat = new THREE.MeshStandardMaterial({
      color: 0x122645,
      normalMap: pbr.armorPlateNormal,
      roughness: 0.42,
      metalness: 0.25,
    });
    const badgeMat = pCache.goldMat;

    this.bodyInst = new THREE.InstancedMesh(bodyGeo, bodyMat, maxOfficers);
    this.vestInst = new THREE.InstancedMesh(vestGeo, vestMat, maxOfficers);
    this.skinInst0 = new THREE.InstancedMesh(skinGeo, pCache.skinMats[0], maxOfficers);
    this.skinInst1 = new THREE.InstancedMesh(skinGeo, pCache.skinMats[4], maxOfficers);
    this.skinInst2 = new THREE.InstancedMesh(skinGeo, pCache.skinMats[6], maxOfficers);
    this.gogglesInst = new THREE.InstancedMesh(gogglesGeo, pCache.sunglassLensMat, maxOfficers);
    this.capInst = new THREE.InstancedMesh(capGeo, capMat, maxOfficers);
    this.helmInst = new THREE.InstancedMesh(helmGeo, helmMat, maxOfficers);
    this.leftLegInst = new THREE.InstancedMesh(leftLegGeo, legMat, maxOfficers);
    this.rightLegInst = new THREE.InstancedMesh(rightLegGeo, legMat, maxOfficers);
    this.badgeInst = new THREE.InstancedMesh(badgeGeo, badgeMat, maxOfficers);
    this.farBodyInst = new THREE.InstancedMesh(farBodyGeo, bodyMat, maxOfficers);
    this.farHelmInst = new THREE.InstancedMesh(farHelmGeo, helmMat, maxOfficers);

    for (const inst of [
      this.bodyInst,
      this.vestInst,
      this.skinInst0,
      this.skinInst1,
      this.skinInst2,
      this.gogglesInst,
      this.capInst,
      this.helmInst,
      this.leftLegInst,
      this.rightLegInst,
      this.badgeInst,
      this.farBodyInst,
      this.farHelmInst,
    ]) {
      inst.frustumCulled = false;
      inst.count = 0;
      this.root.add(inst);
    }

    IRAQI_POLICE_OFFICER_POSTS.forEach((p, idx) => {
      const hasPatrol = p.patrolEndX !== undefined && p.patrolEndZ !== undefined;
      this.officers.push({
        id: idx,
        isPatrolling: hasPatrol,
        wearsCap: idx % 2 === 0,
        hasGoggles: idx % 6 === 0,
        skinTintIdx: idx % this._skinTints.length,
        x: p.x,
        y: 0.04,
        z: p.z,
        yaw: p.yaw,
        homeX: p.x,
        homeZ: p.z,
        patrolEndX: p.patrolEndX ?? p.x,
        patrolEndZ: p.patrolEndZ ?? p.z,
        toEnd: true,
        pauseTimer: 0,
        speed: hasPatrol ? 1.85 : 0,
        walkPhase: idx * 0.9,
        phaseOffset: idx * 1.13,
      });
    });
  }

  private buildCivilianTraffic(): void {
    const pbr = getSharedPbrNormals();
    const { bodyGeo, roofGeo, glassGeo, trimGeo, rimGeo, lightsGeo, taxiSignGeo } =
      createCivilianSedanGeometries();

    const civBodyMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.22,
      metalness: 0.48,
      clearcoat: 0.9,
      clearcoatRoughness: 0.09,
    });
    const civRoofMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.24,
      metalness: 0.36,
      clearcoat: 0.88,
      clearcoatRoughness: 0.1,
    });
    const civGlassMat = new THREE.MeshPhysicalMaterial({
      color: 0x0b1524,
      roughness: 0.07,
      metalness: 0.74,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
    });
    const civTrimMat = new THREE.MeshStandardMaterial({
      color: 0x1b2028,
      normalMap: pbr.tireTreadNormal,
      roughness: 0.68,
      metalness: 0.22,
    });
    const civRimMat = new THREE.MeshStandardMaterial({
      color: 0xdde3ec,
      roughness: 0.22,
      metalness: 0.86,
    });
    const civLightsMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      toneMapped: false,
    });
    const civTaxiSignMat = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xfacc15,
      emissiveIntensity: 1.35,
      roughness: 0.2,
    });

    const sedanPalette = [
      0x0b0f17, // Glossy Black Luxury Executive Sedan (Photo #2 Mercedes style!)
      0xc7cdd4, // Metallic Silver
      0xf4f6f9, // Pearl White
      0x1e293b, // Graphite Charcoal
      0x1e334d, // Midnight Blue
      0xbeb6a8, // Champagne Gold
    ];
    const sportsPalette = [
      0xb91c1c, // Crimson Sport Coupe
      0x0369a1, // Cobalt Sport
      0xf59e0b, // Amber Coupe
      0x047857, // British Racing Emerald
    ];

    const carsPerRoute = 7; // 9 routes * 7 = 63 active multi-class vehicles across open-world boulevards
    const totalCars = CIVILIAN_TRAFFIC_ROUTES.length * carsPerRoute;

    this.civBodyInst = new THREE.InstancedMesh(bodyGeo, civBodyMat, totalCars);
    this.civRoofInst = new THREE.InstancedMesh(roofGeo, civRoofMat, totalCars);
    this.civGlassInst = new THREE.InstancedMesh(glassGeo, civGlassMat, totalCars);
    this.civTrimInst = new THREE.InstancedMesh(trimGeo, civTrimMat, totalCars);
    this.civRimInst = new THREE.InstancedMesh(rimGeo, civRimMat, totalCars);
    this.civLightsInst = new THREE.InstancedMesh(lightsGeo, civLightsMat, totalCars);
    this.civTaxiSignInst = new THREE.InstancedMesh(taxiSignGeo, civTaxiSignMat, totalCars);

    const { heavyBodyGeo, heavyGlassGeo, heavyTrimGeo, heavyLightsGeo, heavyRoofAccentGeo } =
      createHeavyTransitVehicleGeometries();
    this.heavyBodyInst = new THREE.InstancedMesh(heavyBodyGeo, civBodyMat, totalCars);
    this.heavyGlassInst = new THREE.InstancedMesh(heavyGlassGeo, civGlassMat, totalCars);
    this.heavyTrimInst = new THREE.InstancedMesh(heavyTrimGeo, civTrimMat, totalCars);
    this.heavyLightsInst = new THREE.InstancedMesh(heavyLightsGeo, civLightsMat, totalCars);
    this.heavyRoofAccentInst = new THREE.InstancedMesh(heavyRoofAccentGeo, civTaxiSignMat, totalCars);

    // Real soft additive headlight road projection cones on wet asphalt
    const poolGeo = new THREE.PlaneGeometry(3.4, 9.5).rotateX(-Math.PI * 0.5).translate(0, 0.115, -6.8);
    const poolMat = new THREE.MeshBasicMaterial({
      color: 0xfef3c7,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.headlightPoolInst = new THREE.InstancedMesh(poolGeo, poolMat, totalCars);

    // Pre-allocate instanceColor buffers before initial shader compilation
    this.civBodyInst.setColorAt(0, this._color.setHex(0xffffff));
    this.civRoofInst.setColorAt(0, this._color.setHex(0xffffff));
    this.heavyBodyInst.setColorAt(0, this._color.setHex(0xffffff));
    this.heavyRoofAccentInst.setColorAt(0, this._color.setHex(0xffffff));

    for (const inst of [
      this.civBodyInst,
      this.civRoofInst,
      this.civGlassInst,
      this.civTrimInst,
      this.civRimInst,
      this.civLightsInst,
      this.civTaxiSignInst,
      this.heavyBodyInst,
      this.heavyGlassInst,
      this.heavyTrimInst,
      this.heavyLightsInst,
      this.heavyRoofAccentInst,
      this.headlightPoolInst,
    ]) {
      inst.frustumCulled = false;
      inst.count = 0;
      this.root.add(inst);
    }

    CIVILIAN_TRAFFIC_ROUTES.forEach((route, rIdx) => {
      for (let c = 0; c < carsPerRoute; c++) {
        const startWp = c % route.length;
        const p0 = route[startWp];
        const p1 = route[(startWp + 1) % route.length];
        const frac = (c * 0.19) % 0.88;
        const x = p0.x + (p1.x - p0.x) * frac;
        const z = p0.z + (p1.z - p0.z) * frac;
        const yaw = Math.atan2(-(p1.x - p0.x), -(p1.z - p0.z));
        const globalIdx = rIdx * carsPerRoute + c;

        // Multi-class distribution matching Baghdad downtown boulevards (Photo #2)
        let vehicleClass: TrafficVehicleClass = 'sedan';
        const mod = globalIdx % 12;
        if (mod === 1 || mod === 6) vehicleClass = 'taxi';
        else if (mod === 2) vehicleClass = 'luxury';
        else if (mod === 4) vehicleClass = 'bus';
        else if (mod === 7) vehicleClass = 'sports';
        else if (mod === 9) vehicleClass = 'ambulance';
        else if (mod === 10) vehicleClass = 'truck';
        else if (mod === 11 && rIdx % 3 === 0) vehicleClass = 'firetruck';

        const isTaxi = vehicleClass === 'taxi';
        const isHeavy =
          vehicleClass === 'bus' ||
          vehicleClass === 'ambulance' ||
          vehicleClass === 'firetruck' ||
          vehicleClass === 'truck';
        const isSuv = vehicleClass === 'luxury' && globalIdx % 2 === 1;

        let bodyColor = sedanPalette[globalIdx % sedanPalette.length];
        let roofColor = bodyColor;
        if (vehicleClass === 'taxi') {
          bodyColor = 0xf59e0b; // Yellow Baghdad taxi (Photo #2)
          roofColor = 0xfef3c7;
        } else if (vehicleClass === 'luxury') {
          bodyColor = 0x090d14; // Obsidian black luxury executive sedan
          roofColor = 0x090d14;
        } else if (vehicleClass === 'sports') {
          bodyColor = sportsPalette[globalIdx % sportsPalette.length];
          roofColor = bodyColor;
        } else if (vehicleClass === 'bus') {
          bodyColor = 0x1d4ed8; // Blue Baghdad transit bus (Photo #2)
          roofColor = 0xe2e8f0;
        } else if (vehicleClass === 'ambulance') {
          bodyColor = 0xf8fafc;
          roofColor = 0xdc2626;
        } else if (vehicleClass === 'firetruck') {
          bodyColor = 0xb91c1c;
          roofColor = 0xe2e8f0;
        } else if (vehicleClass === 'truck') {
          bodyColor = 0x64748b;
          roofColor = 0xf1f5f9;
        }

        const baseSpeed =
          vehicleClass === 'sports'
            ? 15.2
            : vehicleClass === 'bus' || vehicleClass === 'truck'
              ? 9.8
              : vehicleClass === 'ambulance'
                ? 13.8
                : 12.4;

        this.civilianCars.push({
          routeIdx: rIdx,
          waypoints: route,
          wpIndex: (startWp + 1) % route.length,
          x,
          z,
          yaw,
          speed: baseSpeed,
          maxSpeed: baseSpeed + (globalIdx % 3) * 0.9,
          vehicleClass,
          isTaxi,
          isSuv,
          isHeavy,
          bodyColor,
          roofColor,
          pitch: 0,
          roll: 0,
        });
      }
    });
  }

  reset(): void {
    this.cruisers.forEach((c) => {
      if (c.isPatrolling && c.waypoints.length >= 2) {
        const p0 = c.waypoints[0];
        const p1 = c.waypoints[1];
        c.x = p0.x;
        c.z = p0.z;
        c.yaw = Math.atan2(-(p1.x - p0.x), -(p1.z - p0.z));
        c.wpIndex = 1;
        c.speed = 9.5;
      } else {
        const bay = IRAQI_POLICE_PARKED_BAYS[c.id - 100];
        if (bay) {
          c.x = bay.x;
          c.z = bay.z;
          c.yaw = bay.yaw;
        }
        c.speed = 0;
      }
      c.lod.position.set(c.x, c.y, c.z);
      c.lod.rotation.set(0, c.yaw, 0);
    });
    this.officers.forEach((o) => {
      o.x = o.homeX;
      o.z = o.homeZ;
      o.toEnd = true;
      o.pauseTimer = 0;
      const post = IRAQI_POLICE_OFFICER_POSTS[o.id];
      o.yaw = post ? post.yaw : 0;
      o.speed = o.isPatrolling ? 1.85 : 0;
    });
    const carsPerRoute = 7;
    this.civilianCars.forEach((car, idx) => {
      const route = car.waypoints;
      const startWp = (idx % carsPerRoute) % route.length;
      const p0 = route[startWp];
      const p1 = route[(startWp + 1) % route.length];
      const frac = ((idx % carsPerRoute) * 0.19) % 0.88;
      car.x = p0.x + (p1.x - p0.x) * frac;
      car.z = p0.z + (p1.z - p0.z) * frac;
      car.yaw = Math.atan2(-(p1.x - p0.x), -(p1.z - p0.z));
      car.wpIndex = (startWp + 1) % route.length;
      car.speed = car.maxSpeed;
      car.pitch = 0;
      car.roll = 0;
    });
  }

  getNearestTrafficAudioCue(
    playerPos: THREE.Vector3,
  ): { vehicleClass: TrafficVehicleClass; dist: number; speed: number } | null {
    let bestDistSq = 36 * 36;
    let best: CivilianVehicle | null = null;
    for (let i = 0; i < this.civilianCars.length; i++) {
      const c = this.civilianCars[i];
      if (c.speed < 2.2) continue;
      const dx = c.x - playerPos.x;
      const dz = c.z - playerPos.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = c;
      }
    }
    if (!best) return null;
    return {
      vehicleClass: best.vehicleClass,
      dist: Math.sqrt(bestDistSq),
      speed: best.speed,
    };
  }

  update(dt: number, elapsedTime: number, camera: THREE.Camera, playerPos: THREE.Vector3): void {
    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    const camX = camera.position.x;
    const camZ = camera.position.z;
    this._lookDir.set(0, 0, -1).applyQuaternion(camera.quaternion).normalize();

    // 1. Update Traffic Police Cruisers (patrol routes + alternating red/blue lightbars)
    for (let i = 0; i < this.cruisers.length; i++) {
      const c = this.cruisers[i];
      if (c.isPatrolling && c.waypoints.length >= 2) {
        const wp = c.waypoints[c.wpIndex];
        const dx = wp.x - c.x;
        const dz = wp.z - c.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 4.5) {
          c.wpIndex = (c.wpIndex + 1) % c.waypoints.length;
        } else {
          const desiredYaw = Math.atan2(-dx, -dz);
          let yawDiff = desiredYaw - c.yaw;
          while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
          while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;

          // Slow smoothly for corners or when near the player
          const pDistSq = (c.x - playerPos.x) * (c.x - playerPos.x) + (c.z - playerPos.z) * (c.z - playerPos.z);
          const cornerSlow = Math.abs(yawDiff) > 0.35 ? 6.2 : 11.2;
          const desiredSpd = pDistSq < 110 ? 0.0 : cornerSlow;
          c.speed += (desiredSpd - c.speed) * Math.min(1, safeDt * 3.5);
          c.yaw += yawDiff * Math.min(1, safeDt * 4.2);

          c.x += -Math.sin(c.yaw) * c.speed * safeDt;
          c.z += -Math.cos(c.yaw) * c.speed * safeDt;
          c.wheelSpin -= (c.speed / 0.36) * safeDt;
        }
        c.lod.position.set(c.x, c.y, c.z);
        c.lod.rotation.set(0, c.yaw, 0);
        for (let wi = 0; wi < c.wheels.length; wi++) {
          c.wheels[wi].rotation.x = c.wheelSpin;
        }
      }

      // Smooth strobe lightbar flash only within visible range
      const dSqCam = (c.x - camX) * (c.x - camX) + (c.z - camZ) * (c.z - camZ);
      if (dSqCam < 165 * 165) {
        const pulse = Math.sin((elapsedTime + c.flashPhase) * 11.5);
        c.redMat.emissiveIntensity = pulse > 0 ? 2.4 : 0.15;
        c.blueMat.emissiveIntensity = pulse <= 0 ? 2.4 : 0.15;
      }
    }

    // 2. Update 1.92m Traffic Police Officers (natural sidewalk beats + instanced 60 FPS rendering)
    let nearCount = 0;
    let skin0Count = 0;
    let skin1Count = 0;
    let skin2Count = 0;
    let gogglesCount = 0;
    let capCount = 0;
    let helmCount = 0;
    let farCount = 0;

    for (let i = 0; i < this.officers.length; i++) {
      const o = this.officers[i];
      if (o.isPatrolling) {
        if (o.pauseTimer > 0) {
          o.pauseTimer -= safeDt;
          o.speed = o.speed * Math.max(0, 1 - safeDt * 6);
        } else {
          const tx = o.toEnd ? o.patrolEndX : o.homeX;
          const tz = o.toEnd ? o.patrolEndZ : o.homeZ;
          const dx = tx - o.x;
          const dz = tz - o.z;
          const dist = Math.hypot(dx, dz);
          if (dist < 0.7) {
            o.toEnd = !o.toEnd;
            o.pauseTimer = 1.6 + (o.id % 3) * 0.7;
          } else {
            const targetYaw = Math.atan2(-dx, -dz);
            let diff = targetYaw - o.yaw;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            o.yaw += diff * Math.min(1, safeDt * 5.5);
            const targetSpd = 1.85;
            o.speed += (targetSpd - o.speed) * Math.min(1, safeDt * 5.0);
            o.x += -Math.sin(o.yaw) * o.speed * safeDt;
            o.z += -Math.cos(o.yaw) * o.speed * safeDt;
            o.walkPhase += safeDt * o.speed * 2.3;
          }
        }
      }

      const dxCam = o.x - camX;
      const dzCam = o.z - camZ;
      const distSq = dxCam * dxCam + dzCam * dzCam;
      if (distSq > 260 * 260) continue;
      const dot = distSq > 1 ? (dxCam * this._lookDir.x + dzCam * this._lookDir.z) / Math.sqrt(distSq) : 1;
      if (dot < -0.18 && distSq > 22 * 22) continue;

      const isNear = distSq <= 112 * 112;
      if (!isNear) {
        this._dummy.position.set(o.x, o.y, o.z);
        this._dummy.rotation.set(0, o.yaw, 0);
        this._dummy.scale.set(1, 1, 1);
        this._dummy.updateMatrix();
        this.farBodyInst.setMatrixAt(farCount, this._dummy.matrix);
        this.farHelmInst.setMatrixAt(farCount, this._dummy.matrix);
        farCount++;
        continue;
      }

      const moveWeight = o.speed > 0.2 ? THREE.MathUtils.clamp(o.speed / 2.2, 0.15, 0.85) : 0;
      const gait = stepHumanGaitBiomechanics(
        {
          walkPhase: o.walkPhase,
          moveWeight,
          crouchProgress: 0,
          isProne: false,
          collapsed: false,
          elapsedTime,
          phaseOffset: o.phaseOffset,
        },
        this._gaitPose,
      );

      this._dummy.position.set(o.x, o.y + gait.hipBobY, o.z);
      this._dummy.rotation.order = 'YXZ';
      this._dummy.rotation.set(gait.torsoLeanX, o.yaw + gait.torsoTwistY + gait.headScanY * 0.4, gait.torsoRollZ);
      this._dummy.scale.set(1, 1, 1);
      this._dummy.updateMatrix();

      this.bodyInst.setMatrixAt(nearCount, this._dummy.matrix);
      this.vestInst.setMatrixAt(nearCount, this._dummy.matrix);
      const skinTint = this._skinTints[o.skinTintIdx];
      const faceBucket = o.id % 3;
      if (faceBucket === 0) {
        this.skinInst0.setMatrixAt(skin0Count, this._dummy.matrix);
        this.skinInst0.setColorAt(skin0Count, this._color.setHex(skinTint));
        skin0Count++;
      } else if (faceBucket === 1) {
        this.skinInst1.setMatrixAt(skin1Count, this._dummy.matrix);
        this.skinInst1.setColorAt(skin1Count, this._color.setHex(skinTint));
        skin1Count++;
      } else {
        this.skinInst2.setMatrixAt(skin2Count, this._dummy.matrix);
        this.skinInst2.setColorAt(skin2Count, this._color.setHex(skinTint));
        skin2Count++;
      }
      this.badgeInst.setMatrixAt(nearCount, this._dummy.matrix);

      if (o.hasGoggles) {
        this.gogglesInst.setMatrixAt(gogglesCount++, this._dummy.matrix);
      }
      if (o.wearsCap) {
        this.capInst.setMatrixAt(capCount++, this._dummy.matrix);
      } else {
        this.helmInst.setMatrixAt(helmCount++, this._dummy.matrix);
      }

      this._legDummy.rotation.order = 'YXZ';
      this._legDummy.position.set(o.x, o.y + 0.92 + gait.hipBobY, o.z);
      this._legDummy.scale.set(1, 1, 1);
      this._legDummy.rotation.set(gait.leftLegX, o.yaw, 0);
      this._legDummy.updateMatrix();
      this.leftLegInst.setMatrixAt(nearCount, this._legDummy.matrix);

      this._legDummy.rotation.set(gait.rightLegX, o.yaw, 0);
      this._legDummy.updateMatrix();
      this.rightLegInst.setMatrixAt(nearCount, this._legDummy.matrix);

      nearCount++;
    }

    this.bodyInst.count = nearCount;
    this.vestInst.count = nearCount;
    this.skinInst0.count = skin0Count;
    this.skinInst1.count = skin1Count;
    this.skinInst2.count = skin2Count;
    this.gogglesInst.count = gogglesCount;
    this.capInst.count = capCount;
    this.helmInst.count = helmCount;
    this.leftLegInst.count = nearCount;
    this.rightLegInst.count = nearCount;
    this.badgeInst.count = nearCount;
    this.farBodyInst.count = farCount;
    this.farHelmInst.count = farCount;

    if (this.skinInst0.instanceColor) this.skinInst0.instanceColor.needsUpdate = true;
    if (this.skinInst1.instanceColor) this.skinInst1.instanceColor.needsUpdate = true;
    if (this.skinInst2.instanceColor) this.skinInst2.instanceColor.needsUpdate = true;
    for (const inst of [
      this.bodyInst,
      this.vestInst,
      this.skinInst0,
      this.skinInst1,
      this.skinInst2,
      this.gogglesInst,
      this.capInst,
      this.helmInst,
      this.leftLegInst,
      this.rightLegInst,
      this.badgeInst,
      this.farBodyInst,
      this.farHelmInst,
    ]) {
      inst.instanceMatrix.needsUpdate = true;
    }

    // 3. Update Live GPU-Instanced Multi-Class Traffic (Luxury Sedans, Sports, Taxis, Blue City Buses, Ambulances, Fire Trucks, Cargo Trucks)
    const signalPhase = getTrafficSignalPhaseAtTime(elapsedTime);
    let civCount = 0;
    let taxiCount = 0;
    let heavyCount = 0;
    let heavyAccentCount = 0;
    let poolCount = 0;

    for (let i = 0; i < this.civilianCars.length; i++) {
      const car = this.civilianCars[i];
      const wp = car.waypoints[car.wpIndex];
      const dx = wp.x - car.x;
      const dz = wp.z - car.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 4.2) {
        car.wpIndex = (car.wpIndex + 1) % car.waypoints.length;
      } else {
        const desiredYaw = Math.atan2(-dx, -dz);
        let yawDiff = desiredYaw - car.yaw;
        while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
        while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;

        const fwdX = -Math.sin(car.yaw);
        const fwdZ = -Math.cos(car.yaw);
        let desiredSpd = Math.abs(yawDiff) > 0.32 ? (car.isHeavy ? 5.6 : 7.0) : car.maxSpeed;

        // Traffic Signal Stop-Line Obedience (halt cleanly before zebra crosswalk on red/yellow)
        const movingMostlyNS = Math.abs(fwdZ) >= Math.abs(fwdX);
        const axisSignal = movingMostlyNS ? signalPhase.nsColor : signalPhase.ewColor;
        if (axisSignal !== 'green') {
          for (let si = 0; si < TRAFFIC_SIGNAL_INTERSECTIONS.length; si++) {
            const inter = TRAFFIC_SIGNAL_INTERSECTIONS[si];
            const idxX = inter.x - car.x;
            const idxZ = inter.z - car.z;
            if (Math.abs(idxX) > 22 || Math.abs(idxZ) > 22) continue;
            const alongInter = idxX * fwdX + idxZ * fwdZ;
            const perpInter = Math.abs(idxX * fwdZ - idxZ * fwdX);
            const stopDist = (movingMostlyNS ? inter.ewHalfW : inter.nsHalfW) + (car.isHeavy ? 7.2 : 5.0);
            if (perpInter < 8.5 && alongInter > stopDist && alongInter < stopDist + 9.5) {
              desiredSpd = 0;
              break;
            }
          }
        }

        // Yield cleanly to player & lead vehicles
        const pDx = playerPos.x - car.x;
        const pDz = playerPos.z - car.z;
        const pDistSq = pDx * pDx + pDz * pDz;
        if (pDistSq < 115) {
          desiredSpd = 0.0;
        } else {
          const minGap = car.isHeavy ? 13.5 : 10.0;
          for (let j = 0; j < this.civilianCars.length; j++) {
            if (i === j) continue;
            const other = this.civilianCars[j];
            const odx = other.x - car.x;
            const odz = other.z - car.z;
            const oDistSq = odx * odx + odz * odz;
            if (oDistSq < minGap * minGap) {
              const along = odx * fwdX + odz * fwdZ;
              const lat = Math.abs(odx * fwdZ - odz * fwdX);
              if (along > 0 && along < minGap && lat < 2.6) {
                desiredSpd = Math.min(desiredSpd, Math.max(0, other.speed - 2.2));
              }
            }
          }
        }

        const prevSpd = car.speed;
        car.speed += (desiredSpd - car.speed) * Math.min(1, safeDt * 3.8);
        const accel = (car.speed - prevSpd) / safeDt;
        const targetPitch = THREE.MathUtils.clamp(accel * 0.0028, -0.025, 0.025);
        const targetRoll = THREE.MathUtils.clamp(yawDiff * car.speed * 0.012, -0.048, 0.048);
        car.pitch += (targetPitch - car.pitch) * Math.min(1, safeDt * 7.5);
        car.roll += (targetRoll - car.roll) * Math.min(1, safeDt * 7.5);

        car.yaw += yawDiff * Math.min(1, safeDt * 4.8);
        car.x += fwdX * car.speed * safeDt;
        car.z += fwdZ * car.speed * safeDt;
      }

      const dxCam = car.x - camX;
      const dzCam = car.z - camZ;
      const camDistSq = dxCam * dxCam + dzCam * dzCam;
      if (camDistSq > 330 * 330) continue;
      const dot = camDistSq > 1 ? (dxCam * this._lookDir.x + dzCam * this._lookDir.z) / Math.sqrt(camDistSq) : 1;
      if (dot < -0.18 && camDistSq > 26 * 26) continue;

      this._carDummy.rotation.order = 'YXZ';
      this._carDummy.position.set(car.x, 0.05, car.z);
      this._carDummy.rotation.set(car.pitch, car.yaw, car.roll);

      if (car.isHeavy) {
        const sx = car.vehicleClass === 'bus' ? 1.04 : 0.94;
        const sy = car.vehicleClass === 'bus' ? 1.05 : 0.92;
        const sz = car.vehicleClass === 'bus' ? 1.08 : 0.78;
        this._carDummy.scale.set(sx, sy, sz);
        this._carDummy.updateMatrix();
        this.heavyBodyInst.setMatrixAt(heavyCount, this._carDummy.matrix);
        this.heavyBodyInst.setColorAt(heavyCount, this._color.setHex(car.bodyColor));
        this.heavyGlassInst.setMatrixAt(heavyCount, this._carDummy.matrix);
        this.heavyTrimInst.setMatrixAt(heavyCount, this._carDummy.matrix);
        this.heavyLightsInst.setMatrixAt(heavyCount, this._carDummy.matrix);

        if (car.vehicleClass === 'ambulance' || car.vehicleClass === 'firetruck') {
          const strobeOn = Math.sin(elapsedTime * 11.0 + i) > 0;
          this.heavyRoofAccentInst.setMatrixAt(heavyAccentCount, this._carDummy.matrix);
          this.heavyRoofAccentInst.setColorAt(
            heavyAccentCount,
            this._color.setHex(strobeOn ? 0xef4444 : 0x3b82f6),
          );
          heavyAccentCount++;
        }
        heavyCount++;
      } else {
        const sx = car.vehicleClass === 'sports' ? 1.04 : car.isSuv ? 1.06 : 1.0;
        const sy = car.vehicleClass === 'sports' ? 0.88 : car.isSuv ? 1.15 : 1.0;
        const sz = car.vehicleClass === 'luxury' ? 1.06 : 1.0;
        this._carDummy.scale.set(sx, sy, sz);
        this._carDummy.updateMatrix();

        this.civBodyInst.setMatrixAt(civCount, this._carDummy.matrix);
        this.civBodyInst.setColorAt(civCount, this._color.setHex(car.bodyColor));
        this.civRoofInst.setMatrixAt(civCount, this._carDummy.matrix);
        this.civRoofInst.setColorAt(civCount, this._color.setHex(car.roofColor));
        this.civGlassInst.setMatrixAt(civCount, this._carDummy.matrix);
        this.civTrimInst.setMatrixAt(civCount, this._carDummy.matrix);
        this.civRimInst.setMatrixAt(civCount, this._carDummy.matrix);
        this.civLightsInst.setMatrixAt(civCount, this._carDummy.matrix);

        if (car.isTaxi) {
          this.civTaxiSignInst.setMatrixAt(taxiCount++, this._carDummy.matrix);
        }
        civCount++;
      }

      if (camDistSq < 150 * 150) {
        this._carDummy.rotation.set(0, car.yaw, 0);
        this._carDummy.scale.set(1, 1, 1);
        this._carDummy.updateMatrix();
        this.headlightPoolInst.setMatrixAt(poolCount++, this._carDummy.matrix);
      }
    }

    this.civBodyInst.count = civCount;
    this.civRoofInst.count = civCount;
    this.civGlassInst.count = civCount;
    this.civTrimInst.count = civCount;
    this.civRimInst.count = civCount;
    this.civLightsInst.count = civCount;
    this.civTaxiSignInst.count = taxiCount;
    this.heavyBodyInst.count = heavyCount;
    this.heavyGlassInst.count = heavyCount;
    this.heavyTrimInst.count = heavyCount;
    this.heavyLightsInst.count = heavyCount;
    this.heavyRoofAccentInst.count = heavyAccentCount;
    this.headlightPoolInst.count = poolCount;

    if (this.civBodyInst.instanceColor) this.civBodyInst.instanceColor.needsUpdate = true;
    if (this.civRoofInst.instanceColor) this.civRoofInst.instanceColor.needsUpdate = true;
    if (this.heavyBodyInst.instanceColor) this.heavyBodyInst.instanceColor.needsUpdate = true;
    if (this.heavyRoofAccentInst.instanceColor) this.heavyRoofAccentInst.instanceColor.needsUpdate = true;
    for (const inst of [
      this.civBodyInst,
      this.civRoofInst,
      this.civGlassInst,
      this.civTrimInst,
      this.civRimInst,
      this.civLightsInst,
      this.civTaxiSignInst,
      this.heavyBodyInst,
      this.heavyGlassInst,
      this.heavyTrimInst,
      this.heavyLightsInst,
      this.heavyRoofAccentInst,
      this.headlightPoolInst,
    ]) {
      inst.instanceMatrix.needsUpdate = true;
    }
  }
}
