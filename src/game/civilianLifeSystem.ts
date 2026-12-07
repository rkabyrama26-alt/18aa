import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { getPhotorealisticCharacterCache } from './humanCharacters';
import {
  TRAFFIC_SIGNAL_INTERSECTIONS,
  getTrafficSignalPhaseAtTime,
  stepHumanGaitBiomechanics,
  type HumanGaitPose,
} from './rules';

export type CivilianBehaviorState =
  | 'walking_sidewalk'
  | 'jogging'
  | 'crossing_crosswalk'
  | 'sitting_bench'
  | 'conversing'
  | 'entering_building';

export type CivilianClothingStyle =
  | 'business_suit'
  | 'urban_casual'
  | 'modest_robe'
  | 'medical_coat'
  | 'athletic_jogger';

export interface CivilianAgent {
  id: number;
  state: CivilianBehaviorState;
  style: CivilianClothingStyle;
  waypoints: ReadonlyArray<{ x: number; z: number }>;
  wpIdx: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  targetSpeed: number;
  walkPhase: number;
  phaseOffset: number;
  stateTimer: number;
  pauseDuration: number;
  torsoColor: number;
  legColor: number;
  skinColor: number;
  hairColor: number;
  hasRobeHem: boolean;
  doorFade: number; // 1 = visible outside, 0 = momentarily inside doorway before exiting
}

const SIDEWALK_PROMENADE_LOOPS: ReadonlyArray<ReadonlyArray<{ x: number; z: number }>> = [
  // Loop 0: Grand Baghdad Blvd West Promenade (Hotel/Cafes <-> Central Park <-> Downtown)
  [
    { x: -10.8, z: 145 },
    { x: -10.8, z: 32 },
    { x: -12.6, z: 16 },
    { x: -12.6, z: -2 },
    { x: -10.8, z: -20 },
    { x: -10.8, z: -175 },
    { x: -12.2, z: -175 },
    { x: -12.2, z: 145 },
  ],
  // Loop 1: Grand Baghdad Blvd East Promenade (Hospital <-> Mosques <-> Commercial Towers)
  [
    { x: 10.6, z: -170 },
    { x: 10.6, z: -20 },
    { x: 11.4, z: 16 },
    { x: 11.4, z: 36 },
    { x: 10.6, z: 155 },
    { x: 12.2, z: 155 },
    { x: 12.2, z: -170 },
  ],
  // Loop 2: Central Park Interior Walkways & Pavilion Loop (-44..-13, z: -16..-2)
  [
    { x: -13.5, z: -14.5 },
    { x: -42.5, z: -14.5 },
    { x: -42.5, z: -3.2 },
    { x: -13.5, z: -3.2 },
  ],
  // Loop 3: Baghdad Cross Avenue (z = 6 north & south sidewalks, x = -180..+105)
  [
    { x: -170, z: -1.8 },
    { x: 96, z: -1.8 },
    { x: 96, z: 13.8 },
    { x: -170, z: 13.8 },
  ],
  // Loop 4: Commercial North Ring (-58..-10, z: -115..-32)
  [
    { x: -48.5, z: -33 },
    { x: -48.5, z: -112 },
    { x: -10.8, z: -112 },
    { x: -10.8, z: -33 },
  ],
  // Loop 5: East Commercial Ring (10..48, z: -115..-32)
  [
    { x: 48.5, z: -33 },
    { x: 48.5, z: -112 },
    { x: 10.8, z: -112 },
    { x: 10.8, z: -33 },
  ],
  // Loop 6: Mall & Southern Residential Promenade (-48..48, z: 95..160)
  [
    { x: -14.2, z: 96 },
    { x: -14.2, z: 158 },
    { x: 46.5, z: 158 },
    { x: 46.5, z: 96 },
  ],
  // Loop 7: Crosswalk Crossing Routes across Grand Baghdad Blvd (x: -11.5 <-> +11.5 at signalized intersections)
  [
    { x: -11.4, z: -19.2 },
    { x: 11.4, z: -19.2 },
    { x: 11.4, z: 12.8 },
    { x: -11.4, z: 12.8 },
  ],
  [
    { x: -11.4, z: -78.2 },
    { x: 11.4, z: -78.2 },
    { x: 11.4, z: -65.8 },
    { x: -11.4, z: -65.8 },
  ],
];

// Stationary Sitting Benches & Conversing Spots along Promenade, Central Park, Café Terrace & Hospital
const SITTING_AND_CONVERSING_SLOTS: ReadonlyArray<{
  x: number;
  z: number;
  yaw: number;
  isSitting: boolean;
}> = [
  // Promenade & Park Benches (Photo #1 & #2)
  { x: -11.4, z: 42.5, yaw: Math.PI * 0.5, isSitting: true },
  { x: -11.4, z: 36.2, yaw: Math.PI * 0.5, isSitting: true },
  { x: -14.6, z: 28.0, yaw: -Math.PI * 0.5, isSitting: true }, // Cafe table
  { x: -15.8, z: 28.0, yaw: Math.PI * 0.5, isSitting: true },
  { x: -14.6, z: 22.0, yaw: -Math.PI * 0.5, isSitting: true },
  { x: -15.8, z: 22.0, yaw: Math.PI * 0.5, isSitting: true },
  { x: -19.5, z: -5.2, yaw: Math.PI, isSitting: true },
  { x: -23.0, z: -5.2, yaw: Math.PI, isSitting: true },
  { x: -21.0, z: -12.6, yaw: 0, isSitting: true },
  { x: -25.5, z: -12.6, yaw: 0, isSitting: true },
  { x: -35.5, z: -12.8, yaw: 0, isSitting: true },
  { x: 12.5, z: 28.5, yaw: -Math.PI * 0.5, isSitting: true }, // Hospital plaza bench
  { x: 12.5, z: 21.5, yaw: -Math.PI * 0.5, isSitting: true },
  // Conversing Pairs along Promenades & Park Plaza
  { x: -11.2, z: 29.5, yaw: Math.PI * 0.5, isSitting: false },
  { x: -10.2, z: 29.5, yaw: -Math.PI * 0.5, isSitting: false },
  { x: -15.2, z: -9.0, yaw: Math.PI * 0.25, isSitting: false },
  { x: -14.1, z: -8.2, yaw: -Math.PI * 0.75, isSitting: false },
  { x: 11.2, z: 25.2, yaw: Math.PI * 0.5, isSitting: false },
  { x: 12.3, z: 25.2, yaw: -Math.PI * 0.5, isSitting: false },
  { x: -11.5, z: 103.5, yaw: Math.PI * 0.5, isSitting: false },
  { x: -10.4, z: 103.5, yaw: -Math.PI * 0.5, isSitting: false },
];

// Doorways where pedestrians naturally enter and emerge from buildings
const BUILDING_DOOR_PORTALS: ReadonlyArray<{
  x: number;
  z: number;
  outsideX: number;
  outsideZ: number;
}> = [
  { x: 16.5, z: 25.0, outsideX: 11.4, outsideZ: 25.0 }, // International City Hospital
  { x: -19.5, z: 25.0, outsideX: -12.2, outsideZ: 25.0 }, // Baghdad Luxury Hotel & Cafes
  { x: -17.5, z: 104.0, outsideX: -11.8, outsideZ: 104.0 }, // Baghdad Central Mall
  { x: -28.0, z: -9.0, outsideX: -20.5, outsideZ: -9.0 }, // Central Park Pavilion
];

const TORSO_PALETTE = [
  0x1e293b, // charcoal jacket
  0x0f172a, // black hoodie / coat
  0x1d4ed8, // royal blue shirt
  0xf8fafc, // crisp white shirt / clinical coat
  0x334155, // slate blazer
  0x7c2d12, // burgundy jacket
  0x065f46, // emerald polo
  0x475569, // steel grey
  0x1e1b4b, // midnight indigo
  0xd97706, // warm ochre sweater
];
const LEG_PALETTE = [0x0f172a, 0x1e293b, 0x1e3a5f, 0x334155, 0x27272a];
const SKIN_PALETTE = [0xf2dac4, 0xe8c5a6, 0xd4a987, 0xf8e4d0, 0xc99c7b];
const HAIR_PALETTE = [0x0f172a, 0x1c1917, 0x3f2e21, 0x57534e, 0x1e293b];

export class CivilianLifeSystem {
  readonly root = new THREE.Group();
  readonly agents: CivilianAgent[] = [];

  private torsoInst!: THREE.InstancedMesh;
  private legLInst!: THREE.InstancedMesh;
  private legRInst!: THREE.InstancedMesh;
  private armLInst!: THREE.InstancedMesh;
  private armRInst!: THREE.InstancedMesh;
  private headInst!: THREE.InstancedMesh;
  private hairInst!: THREE.InstancedMesh;
  private robeHemInst!: THREE.InstancedMesh;
  private farBodyInst!: THREE.InstancedMesh;
  private farHeadInst!: THREE.InstancedMesh;

  private readonly _dummy = new THREE.Object3D();
  private readonly _limbDummy = new THREE.Object3D();
  private readonly _color = new THREE.Color();
  private readonly _lookDir = new THREE.Vector3();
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

  constructor(private readonly scene: THREE.Scene) {
    this.buildMeshesAndAgents();
    this.scene.add(this.root);
  }

  private buildMeshesAndAgents(): void {
    const pCache = getPhotorealisticCharacterCache();
    const totalAgents = 220;

    // Anatomical scaled civilian geometries derived from PhotorealisticCharacterCache (pivot bottom-center)
    const torsoGeo = pCache.torsoGeo.clone().translate(0, 1.24, 0);
    const headGeo = mergeGeometries([
      pCache.neckGeo.clone().translate(0, 1.59, 0).toNonIndexed(),
      pCache.headGeo.clone().translate(0, 1.72, 0).toNonIndexed(),
    ])!;
    const hairGeo = pCache.hairCrownGeo.clone().translate(0, 1.75, -0.01);
    const legGeo = mergeGeometries([
      pCache.thighGeo.clone().translate(0, -0.22, 0).toNonIndexed(),
      pCache.calfGeo.clone().translate(0, -0.6, 0).toNonIndexed(),
      pCache.shoeGeo.clone().translate(0, -0.84, 0.04).toNonIndexed(),
    ])!;
    const armGeo = mergeGeometries([
      pCache.upperArmGeo.clone().translate(0, -0.14, 0).toNonIndexed(),
      pCache.forearmGeo.clone().translate(0, -0.38, 0.02).toNonIndexed(),
      pCache.handGeo.clone().translate(0, -0.54, 0.03).toNonIndexed(),
    ])!;
    const robeHemGeo = new THREE.CylinderGeometry(0.18, 0.27, 0.72, 12, 1, true).translate(0, 0.56, 0);

    const farBodyGeo = pCache.farBodyGeo.clone();
    const farHeadGeo = new THREE.SphereGeometry(0.15, 8, 6).translate(0, 1.72, 0);

    const torsoMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.72,
      metalness: 0.04,
      sheen: 0.35,
      sheenRoughness: 0.65,
    });
    const legMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, metalness: 0.05 });
    const skinMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: pCache.faceTextures[0],
      bumpMap: pCache.faceBumpTex,
      bumpScale: 0.008,
      roughness: 0.54,
      metalness: 0.02,
      sheen: 0.28,
    });
    const hairMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.68, metalness: 0.04 });
    const robeMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.82,
      sheen: 0.45,
      side: THREE.DoubleSide,
    });

    this.torsoInst = new THREE.InstancedMesh(torsoGeo, torsoMat, totalAgents);
    this.legLInst = new THREE.InstancedMesh(legGeo, legMat, totalAgents);
    this.legRInst = new THREE.InstancedMesh(legGeo, legMat, totalAgents);
    this.armLInst = new THREE.InstancedMesh(armGeo, torsoMat, totalAgents);
    this.armRInst = new THREE.InstancedMesh(armGeo, torsoMat, totalAgents);
    this.headInst = new THREE.InstancedMesh(headGeo, skinMat, totalAgents);
    this.hairInst = new THREE.InstancedMesh(hairGeo, hairMat, totalAgents);
    this.robeHemInst = new THREE.InstancedMesh(robeHemGeo, robeMat, totalAgents);
    this.farBodyInst = new THREE.InstancedMesh(farBodyGeo, torsoMat, totalAgents);
    this.farHeadInst = new THREE.InstancedMesh(farHeadGeo, skinMat, totalAgents);

    // Pre-allocate instance colors before initial compile
    for (const inst of [
      this.torsoInst,
      this.legLInst,
      this.legRInst,
      this.armLInst,
      this.armRInst,
      this.headInst,
      this.hairInst,
      this.robeHemInst,
      this.farBodyInst,
    ]) {
      inst.setColorAt(0, this._color.setHex(0xffffff));
    }

    for (const inst of [
      this.torsoInst,
      this.legLInst,
      this.legRInst,
      this.armLInst,
      this.armRInst,
      this.headInst,
      this.hairInst,
      this.robeHemInst,
      this.farBodyInst,
      this.farHeadInst,
    ]) {
      inst.frustumCulled = false;
      inst.count = 0;
      inst.computeBoundingSphere();
      this.root.add(inst);
    }

    this.populateAgents(totalAgents);
  }

  private populateAgents(totalAgents: number): void {
    this.agents.length = 0;
    for (let i = 0; i < totalAgents; i++) {
      // Reserve first slots for stationary sitting & conversing actors
      if (i < SITTING_AND_CONVERSING_SLOTS.length) {
        const slot = SITTING_AND_CONVERSING_SLOTS[i];
        const state: CivilianBehaviorState = slot.isSitting ? 'sitting_bench' : 'conversing';
        const hasRobeHem = !slot.isSitting && i % 3 === 1;
        this.agents.push({
          id: i,
          state,
          style: hasRobeHem ? 'modest_robe' : i % 2 === 0 ? 'business_suit' : 'urban_casual',
          waypoints: SIDEWALK_PROMENADE_LOOPS[0],
          wpIdx: 0,
          x: slot.x,
          y: slot.isSitting ? 0.14 : 0.14,
          z: slot.z,
          yaw: slot.yaw,
          speed: 0,
          targetSpeed: 0,
          walkPhase: i * 0.7,
          phaseOffset: i * 1.19,
          stateTimer: 0,
          pauseDuration: 0,
          torsoColor: hasRobeHem ? 0x0f172a : TORSO_PALETTE[i % TORSO_PALETTE.length],
          legColor: LEG_PALETTE[i % LEG_PALETTE.length],
          skinColor: SKIN_PALETTE[i % SKIN_PALETTE.length],
          hairColor: HAIR_PALETTE[i % HAIR_PALETTE.length],
          hasRobeHem,
          doorFade: 1,
        });
        continue;
      }

      // Reserve 12 agents for entering/exiting Hospital, Hotel, Mall & Park Pavilion doors
      if (i < SITTING_AND_CONVERSING_SLOTS.length + 12) {
        const portal = BUILDING_DOOR_PORTALS[(i - SITTING_AND_CONVERSING_SLOTS.length) % BUILDING_DOOR_PORTALS.length];
        const isMedical = portal.x > 14 && portal.z > 18 && portal.z < 32;
        const dx = portal.outsideX - portal.x;
        const dz = portal.outsideZ - portal.z;
        const frac = ((i * 0.37) % 0.9);
        this.agents.push({
          id: i,
          state: 'entering_building',
          style: isMedical ? 'medical_coat' : 'urban_casual',
          waypoints: [
            { x: portal.x, z: portal.z },
            { x: portal.outsideX, z: portal.outsideZ },
          ],
          wpIdx: i % 2,
          x: portal.x + dx * frac,
          y: 0.14,
          z: portal.z + dz * frac,
          yaw: Math.atan2(-dx, -dz),
          speed: 1.35,
          targetSpeed: 1.35,
          walkPhase: i * 1.1,
          phaseOffset: i * 0.91,
          stateTimer: (i % 4) * 1.2,
          pauseDuration: 2.8,
          torsoColor: isMedical ? 0xf8fafc : TORSO_PALETTE[i % TORSO_PALETTE.length],
          legColor: isMedical ? 0x1e3a5f : LEG_PALETTE[i % LEG_PALETTE.length],
          skinColor: SKIN_PALETTE[i % SKIN_PALETTE.length],
          hairColor: HAIR_PALETTE[i % HAIR_PALETTE.length],
          hasRobeHem: !isMedical && i % 5 === 0,
          doorFade: 1,
        });
        continue;
      }

      // Remaining ~188 agents populate sidewalks, park trails, crosswalks & joggers
      const loopIdx = i % SIDEWALK_PROMENADE_LOOPS.length;
      const loop = SIDEWALK_PROMENADE_LOOPS[loopIdx];
      const wpStart = i % loop.length;
      const p0 = loop[wpStart];
      const p1 = loop[(wpStart + 1) % loop.length];
      const frac = ((i * 0.193) % 0.94);
      const x = p0.x + (p1.x - p0.x) * frac + ((i % 3) - 1) * 0.45;
      const z = p0.z + (p1.z - p0.z) * frac + (((i >> 1) % 3) - 1) * 0.35;
      const isJogger = loopIdx === 2 && i % 4 === 0;
      const isCrosswalk = loopIdx >= 7;
      const hasRobeHem = !isJogger && i % 5 === 2;
      const speed = isJogger ? 3.25 : 1.38 + (i % 4) * 0.14;

      this.agents.push({
        id: i,
        state: isJogger ? 'jogging' : isCrosswalk ? 'crossing_crosswalk' : 'walking_sidewalk',
        style: isJogger
          ? 'athletic_jogger'
          : hasRobeHem
            ? 'modest_robe'
            : i % 3 === 0
              ? 'business_suit'
              : 'urban_casual',
        waypoints: loop,
        wpIdx: (wpStart + 1) % loop.length,
        x,
        y: 0.14,
        z,
        yaw: Math.atan2(-(p1.x - p0.x), -(p1.z - p0.z)),
        speed,
        targetSpeed: speed,
        walkPhase: i * 0.83,
        phaseOffset: i * 1.37,
        stateTimer: 0,
        pauseDuration: 0,
        torsoColor: hasRobeHem ? 0x0f172a : TORSO_PALETTE[i % TORSO_PALETTE.length],
        legColor: hasRobeHem ? 0x0f172a : LEG_PALETTE[i % LEG_PALETTE.length],
        skinColor: SKIN_PALETTE[i % SKIN_PALETTE.length],
        hairColor: HAIR_PALETTE[i % HAIR_PALETTE.length],
        hasRobeHem,
        doorFade: 1,
      });
    }
  }

  reset(): void {
    this.populateAgents(220);
  }

  update(dt: number, elapsedTime: number, camera: THREE.Camera, playerPos: THREE.Vector3): void {
    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    const camX = camera.position.x;
    const camZ = camera.position.z;
    this._lookDir.set(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
    const signalPhase = getTrafficSignalPhaseAtTime(elapsedTime);

    let nearCount = 0;
    let robeCount = 0;
    let farCount = 0;

    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];

      if (a.state === 'walking_sidewalk' || a.state === 'jogging' || a.state === 'crossing_crosswalk' || a.state === 'entering_building') {
        if (a.stateTimer > 0) {
          a.stateTimer -= safeDt;
          a.speed += (0 - a.speed) * Math.min(1, safeDt * 6);
        } else {
          const wp = a.waypoints[a.wpIdx];
          const dx = wp.x - a.x;
          const dz = wp.z - a.z;
          const dist = Math.hypot(dx, dz);
          if (dist < 0.75) {
            if (a.state === 'entering_building') {
              a.stateTimer = a.wpIdx === 0 ? a.pauseDuration : 0.4;
              a.wpIdx = (a.wpIdx + 1) % a.waypoints.length;
            } else {
              a.wpIdx = (a.wpIdx + 1) % a.waypoints.length;
            }
          } else {
            const desiredYaw = Math.atan2(-dx, -dz);
            let diff = desiredYaw - a.yaw;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            a.yaw += diff * Math.min(1, safeDt * 5.2);

            let desiredSpd = a.targetSpeed;
            // Pedestrians about to cross East-West across Central Blvd obey E-W walk signal
            if (a.state === 'crossing_crosswalk' && Math.abs(dx) > Math.abs(dz)) {
              const nearRoadEdge = Math.abs(a.x) > 7.2 && Math.abs(a.x) < 10.6;
              if (nearRoadEdge && signalPhase.ewColor !== 'green') {
                // Only wait if approaching traffic side (going toward center x=0)
                if ((a.x < 0 && dx > 0) || (a.x > 0 && dx < 0)) {
                  desiredSpd = 0;
                }
              }
            }
            // Polite avoidance near player
            const pdx = a.x - playerPos.x;
            const pdz = a.z - playerPos.z;
            if (pdx * pdx + pdz * pdz < 4.0) {
              desiredSpd = 0;
            }

            a.speed += (desiredSpd - a.speed) * Math.min(1, safeDt * 4.5);
            a.x += -Math.sin(a.yaw) * a.speed * safeDt;
            a.z += -Math.cos(a.yaw) * a.speed * safeDt;
            a.walkPhase += safeDt * a.speed * (a.state === 'jogging' ? 2.9 : 2.35);
          }
        }
      }

      // Cull strictly outside visible radius or far behind camera
      const dxCam = a.x - camX;
      const dzCam = a.z - camZ;
      const distSq = dxCam * dxCam + dzCam * dzCam;
      if (distSq > 260 * 260) continue;
      const dot = distSq > 1 ? (dxCam * this._lookDir.x + dzCam * this._lookDir.z) / Math.sqrt(distSq) : 1;
      if (dot < -0.18 && distSq > 20 * 20) continue;

      if (distSq > 115 * 115) {
        this._dummy.position.set(a.x, a.y, a.z);
        this._dummy.rotation.set(0, a.yaw, 0);
        this._dummy.scale.set(1, 1, 1);
        this._dummy.updateMatrix();
        this.farBodyInst.setMatrixAt(farCount, this._dummy.matrix);
        this.farBodyInst.setColorAt(farCount, this._color.setHex(a.torsoColor));
        this.farHeadInst.setMatrixAt(farCount, this._dummy.matrix);
        farCount++;
        continue;
      }

      const isSitting = a.state === 'sitting_bench';
      const isConversing = a.state === 'conversing';
      const moveWeight = isSitting ? 0 : THREE.MathUtils.clamp(a.speed / 2.6, 0, 1);

      const gait = stepHumanGaitBiomechanics(
        {
          walkPhase: a.walkPhase,
          moveWeight,
          crouchProgress: 0,
          isProne: false,
          collapsed: false,
          elapsedTime,
          phaseOffset: a.phaseOffset,
        },
        this._gaitPose,
      );

      const seatDropY = isSitting ? -0.34 : 0;
      const converseHeadNod = isConversing ? Math.sin(elapsedTime * 3.1 + a.phaseOffset) * 0.14 : gait.headScanY;
      const converseArmGesture = isConversing ? -0.45 + Math.sin(elapsedTime * 3.4 + a.phaseOffset) * 0.28 : 0;

      // Torso, Head & Hair
      this._dummy.rotation.order = 'YXZ';
      this._dummy.position.set(a.x, a.y + gait.hipBobY + seatDropY, a.z);
      this._dummy.rotation.set(
        isSitting ? 0.08 : gait.torsoLeanX,
        a.yaw + gait.torsoTwistY + converseHeadNod * 0.25,
        gait.torsoRollZ,
      );
      this._dummy.scale.set(1, 1, 1);
      this._dummy.updateMatrix();

      this.torsoInst.setMatrixAt(nearCount, this._dummy.matrix);
      this.torsoInst.setColorAt(nearCount, this._color.setHex(a.torsoColor));
      this.headInst.setMatrixAt(nearCount, this._dummy.matrix);
      this.headInst.setColorAt(nearCount, this._color.setHex(a.skinColor));
      this.hairInst.setMatrixAt(nearCount, this._dummy.matrix);
      this.hairInst.setColorAt(nearCount, this._color.setHex(a.hairColor));

      // Flowing Abaya / Coat Lower Hem Sway synced to leg stride
      if (a.hasRobeHem) {
        this._limbDummy.position.set(a.x, a.y + gait.hipBobY * 0.7, a.z);
        this._limbDummy.rotation.set(
          Math.sin(a.walkPhase) * 0.08 * moveWeight,
          a.yaw,
          Math.cos(a.walkPhase) * 0.05 * moveWeight,
        );
        this._limbDummy.scale.set(1, 1, 1);
        this._limbDummy.updateMatrix();
        this.robeHemInst.setMatrixAt(robeCount, this._limbDummy.matrix);
        this.robeHemInst.setColorAt(robeCount, this._color.setHex(a.torsoColor));
        robeCount++;
      }

      // Legs (hip pivot at y = 0.88)
      const leftLegAngle = isSitting ? -1.35 : gait.leftLegX;
      const rightLegAngle = isSitting ? -1.35 : gait.rightLegX;
      this._limbDummy.rotation.order = 'YXZ';
      this._limbDummy.position.set(a.x - Math.cos(a.yaw) * 0.1, a.y + 0.88 + gait.hipBobY + seatDropY, a.z + Math.sin(a.yaw) * 0.1);
      this._limbDummy.rotation.set(leftLegAngle, a.yaw, 0);
      this._limbDummy.scale.set(1, 1, 1);
      this._limbDummy.updateMatrix();
      this.legLInst.setMatrixAt(nearCount, this._limbDummy.matrix);
      this.legLInst.setColorAt(nearCount, this._color.setHex(a.legColor));

      this._limbDummy.position.set(a.x + Math.cos(a.yaw) * 0.1, a.y + 0.88 + gait.hipBobY + seatDropY, a.z - Math.sin(a.yaw) * 0.1);
      this._limbDummy.rotation.set(rightLegAngle, a.yaw, 0);
      this._limbDummy.updateMatrix();
      this.legRInst.setMatrixAt(nearCount, this._limbDummy.matrix);
      this.legRInst.setColorAt(nearCount, this._color.setHex(a.legColor));

      // Arms (counter-swing opposite to legs, or conversing gesture, or resting on lap when seated)
      const armSwing = moveWeight * (a.state === 'jogging' ? 0.85 : 0.45);
      const leftArmAngle = isSitting ? -0.58 : isConversing ? converseArmGesture * 0.5 : -Math.sin(a.walkPhase) * armSwing;
      const rightArmAngle = isSitting ? -0.58 : isConversing ? converseArmGesture : Math.sin(a.walkPhase) * armSwing;
      this._limbDummy.position.set(a.x - Math.cos(a.yaw) * 0.24, a.y + 1.44 + gait.hipBobY + seatDropY, a.z + Math.sin(a.yaw) * 0.24);
      this._limbDummy.rotation.set(leftArmAngle, a.yaw, 0.06);
      this._limbDummy.updateMatrix();
      this.armLInst.setMatrixAt(nearCount, this._limbDummy.matrix);
      this.armLInst.setColorAt(nearCount, this._color.setHex(a.torsoColor));

      this._limbDummy.position.set(a.x + Math.cos(a.yaw) * 0.24, a.y + 1.44 + gait.hipBobY + seatDropY, a.z - Math.sin(a.yaw) * 0.24);
      this._limbDummy.rotation.set(rightArmAngle, a.yaw, -0.06);
      this._limbDummy.updateMatrix();
      this.armRInst.setMatrixAt(nearCount, this._limbDummy.matrix);
      this.armRInst.setColorAt(nearCount, this._color.setHex(a.torsoColor));

      nearCount++;
    }

    this.torsoInst.count = nearCount;
    this.legLInst.count = nearCount;
    this.legRInst.count = nearCount;
    this.armLInst.count = nearCount;
    this.armRInst.count = nearCount;
    this.headInst.count = nearCount;
    this.hairInst.count = nearCount;
    this.robeHemInst.count = robeCount;
    this.farBodyInst.count = farCount;
    this.farHeadInst.count = farCount;

    for (const inst of [
      this.torsoInst,
      this.legLInst,
      this.legRInst,
      this.armLInst,
      this.armRInst,
      this.headInst,
      this.hairInst,
      this.robeHemInst,
      this.farBodyInst,
      this.farHeadInst,
    ]) {
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    }
  }
}
