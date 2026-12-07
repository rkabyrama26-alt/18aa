import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  HEROES_PER_HELI,
  HERO_BASE_STAGING_ORIGIN,
  HERO_HELI_COUNT,
  HERO_HELI_PADS,
  HERO_SQUAD_COUNT,
  applyFormationSeparationForce,
  computeHeroFastRopeSlot,
  getWalkableElevationAt,
  shouldUnitEngageHostileTarget,
  stepHumanGaitBiomechanics,
  type HumanGaitPose,
} from './rules';
import { stepHelicopterKinematics } from './spaceAndForestLogic';
import { getDigitalCamoTexture } from './models';
import { getPhase2AssetTextures } from './pbrMaterials';
import { getPhotorealisticCharacterCache } from './humanCharacters';
import type { HeroHeliPhase, HeroOrder } from './types';

export interface HeroHostileTarget {
  id: string;
  x: number;
  y: number;
  z: number;
  isActiveThreat: boolean;
  hp: number;
}

interface HeroHeliRuntime {
  index: number;
  lod: THREE.LOD;
  mainRotor: THREE.Group;
  tailRotor: THREE.Group;
  rotorBlurDisc: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  speed: number;
  padX: number;
  padZ: number;
  dropX: number;
  dropZ: number;
  ropeExtend: number; // 0..1
  hp: number;
  maxHp: number;
  alive: boolean;
}

interface HeroSoldierRuntime {
  index: number;
  heliIndex: number;
  slotInHeli: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  targetX: number;
  targetZ: number;
  aboard: boolean;
  ropingProgress: number; // 0 = top at belly, 1 = ground
  fireCooldown: number;
  flashTimer: number;
  walkPhase: number;
  moveWeight: number;
  hp: number;
  maxHp: number;
  alive: boolean;
}

function buildDarkAssaultHelicopterLod(): {
  lod: THREE.LOD;
  mainRotor: THREE.Group;
  tailRotor: THREE.Group;
  rotorBlurDisc: THREE.Mesh;
} {
  const lod = new THREE.LOD();
  const hi = new THREE.Group();
  const lo = new THREE.Group();
  const p2 = getPhase2AssetTextures();

  const matteDarkMat = new THREE.MeshStandardMaterial({
    color: 0x2f3844,
    map: p2.heliGunshipMap,
    normalMap: p2.aerospaceNormal,
    normalScale: new THREE.Vector2(0.58, 0.58),
    roughnessMap: p2.aerospaceRoughness,
    roughness: 0.44,
    metalness: 0.56,
    envMapIntensity: 1.4,
  });
  const gunmetalMat = new THREE.MeshStandardMaterial({
    color: 0x161a20,
    normalMap: p2.aerospaceNormal,
    roughness: 0.34,
    metalness: 0.78,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x071a29,
    roughness: 0.06,
    metalness: 0.9,
    clearcoat: 0.96,
    clearcoatRoughness: 0.06,
    transparent: true,
    opacity: 0.86,
    envMapIntensity: 2.0,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x14171c,
    roughness: 0.88,
    normalMap: p2.tankTrackTreadNormal,
    normalScale: new THREE.Vector2(0.85, 0.85),
  });
  const rotorMat = new THREE.MeshStandardMaterial({
    color: 0x181c22,
    normalMap: p2.aerospaceNormal,
    roughness: 0.46,
    metalness: 0.48,
  });
  const blurMat = new THREE.MeshBasicMaterial({
    color: 0x334155,
    transparent: true,
    opacity: 0.22,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  // Contoured stealth-attack fuselage + twin engine pods
  const hullGeo = mergeGeometries([
    new THREE.CylinderGeometry(0.88, 0.96, 6.2, 10).rotateX(Math.PI * 0.5).scale(1.0, 0.86, 1.0).translate(0, 1.28, 0),
    new THREE.CylinderGeometry(0.56, 0.86, 2.3, 10).rotateX(Math.PI * 0.5).translate(0, 1.08, -3.7),
    new THREE.ConeGeometry(0.56, 1.4, 10).rotateX(-Math.PI * 0.5).translate(0, 0.94, -5.0),
    // Twin turbo-shaft nacelles
    new THREE.CylinderGeometry(0.46, 0.42, 3.2, 10).rotateX(Math.PI * 0.5).translate(-0.98, 1.85, 0.35),
    new THREE.CylinderGeometry(0.46, 0.42, 3.2, 10).rotateX(Math.PI * 0.5).translate(0.98, 1.85, 0.35),
    // Tapered tail boom & swept vertical fin
    new THREE.CylinderGeometry(0.28, 0.44, 6.2, 8).rotateX(Math.PI * 0.5).translate(0, 1.52, 5.6),
    new THREE.BoxGeometry(0.22, 1.98, 1.08).rotateX(-0.32).translate(0, 2.45, 8.45),
    new THREE.BoxGeometry(2.45, 0.14, 0.72).translate(0, 1.48, 8.2),
    // Stub weapons wings
    new THREE.BoxGeometry(5.8, 0.2, 1.18).translate(0, 1.32, -0.35),
  ])!;
  const hullMesh = new THREE.Mesh(hullGeo, matteDarkMat);
  hullMesh.castShadow = true;
  hi.add(hullMesh);

  // Faceted tandem armored cockpit canopy + internal pilots + nose FLIR sensor turret + chin 30mm cannon + rocket/missile pods
  const canopyProfile = new THREE.Shape();
  canopyProfile.moveTo(-1.55, 0.0);
  canopyProfile.lineTo(-1.32, 0.48);
  canopyProfile.lineTo(-0.42, 0.72);
  canopyProfile.lineTo(-0.18, 0.92);
  canopyProfile.lineTo(0.82, 0.92);
  canopyProfile.lineTo(1.22, 0.42);
  canopyProfile.lineTo(1.22, 0.0);
  canopyProfile.closePath();
  const canopyGeo = new THREE.ExtrudeGeometry(canopyProfile, {
    depth: 1.06,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.06,
    bevelSegments: 2,
  });
  canopyGeo.translate(0, 0, -0.53);
  canopyGeo.rotateY(-Math.PI * 0.5);
  const canopy = new THREE.Mesh(canopyGeo, glassMat);
  canopy.position.set(0, 1.48, -2.55);
  hi.add(canopy);

  // Armored canopy framing ribs + dual flight crew helmets visible through glass
  const frameBow = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.1, 0.14), matteDarkMat);
  frameBow.position.set(0, 2.24, -2.58);
  hi.add(frameBow);
  const pilotHelmMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.35, metalness: 0.4 });
  for (const pz of [-3.22, -2.02]) {
    const pHead = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 7), pilotHelmMat);
    pHead.position.set(0, pz < -2.5 ? 1.88 : 2.12, pz);
    hi.add(pHead);
  }

  const nosePod = new THREE.Mesh(new THREE.SphereGeometry(0.44, 12, 8), gunmetalMat);
  nosePod.position.set(0, 0.96, -5.58);
  hi.add(nosePod);

  const chinCannon = new THREE.Mesh(
    new THREE.CylinderGeometry(0.06, 0.08, 1.95, 7).rotateX(Math.PI * 0.5),
    gunmetalMat,
  );
  chinCannon.position.set(0, 0.48, -4.45);
  hi.add(chinCannon);

  const navRedMat = new THREE.MeshBasicMaterial({ color: 0xff2a2a });
  const navGreenMat = new THREE.MeshBasicMaterial({ color: 0x22ff66 });
  const tailBeacon = new THREE.Mesh(new THREE.SphereGeometry(0.09, 6, 6), navRedMat);
  tailBeacon.position.set(0, 3.44, 8.72);
  hi.add(tailBeacon);

  for (const sx of [-1, 1]) {
    const rocketPod = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.28, 1.9, 10).rotateX(Math.PI * 0.5),
      gunmetalMat,
    );
    rocketPod.position.set(sx * 1.92, 0.96, -0.45);
    hi.add(rocketPod);

    const missileRack = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.34, 1.65), gunmetalMat);
    missileRack.position.set(sx * 2.55, 0.94, -0.45);
    hi.add(missileRack);

    const wingNav = new THREE.Mesh(new THREE.SphereGeometry(0.085, 6, 6), sx < 0 ? navRedMat : navGreenMat);
    wingNav.position.set(sx * 2.94, 1.32, -0.35);
    hi.add(wingNav);

    // Landing gear struts & treaded wheels
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1.05, 6), gunmetalMat);
    strut.rotation.z = sx * 0.36;
    strut.position.set(sx * 1.05, 0.42, -1.75);
    hi.add(strut);
    const wheel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.32, 0.24, 12).rotateZ(Math.PI * 0.5),
      tireMat,
    );
    wheel.position.set(sx * 1.24, 0.14, -1.75);
    hi.add(wheel);
  }

  // Main 4-Blade Rotor Hub + Rotor Blur Disk
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 0.72, 10), gunmetalMat);
  mast.position.set(0, 2.32, 0.15);
  hi.add(mast);

  const mainRotor = new THREE.Group();
  mainRotor.position.set(0, 2.68, 0.15);
  const hubCap = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), gunmetalMat);
  hubCap.scale.set(1, 0.55, 1);
  mainRotor.add(hubCap);
  for (let b = 0; b < 4; b++) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.04, 6.2), rotorMat);
    blade.rotation.y = (b * Math.PI) / 2;
    blade.position.set(Math.sin(blade.rotation.y) * 3.1, 0, Math.cos(blade.rotation.y) * 3.1);
    mainRotor.add(blade);
  }
  hi.add(mainRotor);

  const rotorBlurDisc = new THREE.Mesh(new THREE.CircleGeometry(6.2, 24).rotateX(-Math.PI * 0.5), blurMat);
  rotorBlurDisc.position.set(0, 2.66, 0.15);
  hi.add(rotorBlurDisc);

  // Tail Rotor (X-configuration 4-blade)
  const tailRotor = new THREE.Group();
  tailRotor.position.set(-0.42, 2.75, 8.65);
  for (let tb = 0; tb < 4; tb++) {
    const tBlade = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.35, 0.14), rotorMat);
    tBlade.rotation.x = tb * (Math.PI / 2) + 0.35;
    tailRotor.add(tBlade);
  }
  hi.add(tailRotor);

  // Distant LOD1 helicopter silhouette (> 260m): fuselage + nose + tail boom + swept fin + rotor blur + stub wing
  const loFuse = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.08, 7.6, 8).rotateX(Math.PI / 2).scale(0.95, 0.88, 1), matteDarkMat);
  loFuse.position.set(0, 1.35, -0.4);
  lo.add(loFuse);
  const loNose = new THREE.Mesh(new THREE.ConeGeometry(0.88, 2.2, 8).rotateX(-Math.PI / 2), matteDarkMat);
  loNose.position.set(0, 1.25, -5.2);
  lo.add(loNose);
  const loTail = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.44, 5.4, 6).rotateX(Math.PI / 2), matteDarkMat);
  loTail.position.set(0, 1.65, 5.8);
  lo.add(loTail);
  const loFin = new THREE.Mesh(new THREE.ConeGeometry(0.65, 1.85, 4).scale(0.28, 1, 1.15), matteDarkMat);
  loFin.position.set(0, 2.55, 8.3);
  lo.add(loFin);
  const loWings = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.36, 5.4, 6).rotateZ(Math.PI / 2).scale(1, 0.45, 1.5), matteDarkMat);
  loWings.position.set(0, 1.28, -0.35);
  lo.add(loWings);
  const loDisc = new THREE.Mesh(new THREE.CircleGeometry(6.0, 14).rotateX(-Math.PI * 0.5), blurMat);
  loDisc.position.set(0, 2.66, 0.15);
  lo.add(loDisc);

  lod.addLevel(hi, 0);
  lod.addLevel(lo, 260);
  return { lod, mainRotor, tailRotor, rotorBlurDisc };
}

export class HeroHeliSquadSystem {
  public readonly root = new THREE.Group();
  public phase: HeroHeliPhase = 'staged';
  public order: HeroOrder = 'hold';
  public dropX = HERO_BASE_STAGING_ORIGIN[0];
  public dropZ = HERO_BASE_STAGING_ORIGIN[2] - 220;

  public readonly helis: HeroHeliRuntime[] = [];
  public readonly heroes: HeroSoldierRuntime[] = [];

  private readonly upperBodyInst: THREE.InstancedMesh;
  private readonly leftLegInst: THREE.InstancedMesh;
  private readonly rightLegInst: THREE.InstancedMesh;
  private readonly armorTorsoInst: THREE.InstancedMesh;
  private readonly helmetNvgInst: THREE.InstancedMesh;
  private readonly patrolCapInst: THREE.InstancedMesh;
  private readonly beretInst: THREE.InstancedMesh;
  private readonly skinHandsInst0: THREE.InstancedMesh;
  private readonly skinHandsInst1: THREE.InstancedMesh;
  private readonly skinHandsInst2: THREE.InstancedMesh;
  private readonly carbineInst: THREE.InstancedMesh;
  private readonly woodGuardInst: THREE.InstancedMesh;
  private readonly ropeInst: THREE.InstancedMesh;
  private readonly flashInst: THREE.InstancedMesh;
  private readonly dustInst: THREE.InstancedMesh;

  private readonly _dummy = new THREE.Object3D();
  private readonly _legDummy = new THREE.Object3D();
  private readonly _color = new THREE.Color();
  private readonly _zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
  private readonly _heliNeighborScratch: Array<{ x: number; z: number }> = [];
  private readonly _heroNeighborScratch: Array<{ x: number; z: number }> = [];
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
  private readonly _skinTints = [0xffffff, 0xf2dac4, 0xe8c5a6, 0xd4a987, 0xf8e4d0, 0xc99c7b];

  private cmdX = HERO_BASE_STAGING_ORIGIN[0];
  private cmdZ = HERO_BASE_STAGING_ORIGIN[2];
  private phaseTimer = 0;

  constructor() {
    // 10 Dark Matte Attack-Transport Helicopters (THREE.LOD)
    for (let h = 0; h < HERO_HELI_COUNT; h++) {
      const pad = HERO_HELI_PADS[h] ?? HERO_HELI_PADS[0];
      const { lod, mainRotor, tailRotor, rotorBlurDisc } = buildDarkAssaultHelicopterLod();
      lod.position.set(pad[0], 0.18, pad[2]);
      lod.rotation.y = Math.PI;
      this.root.add(lod);
      this.helis.push({
        index: h,
        lod,
        mainRotor,
        tailRotor,
        rotorBlurDisc,
        x: pad[0],
        y: 0.18,
        z: pad[2],
        yaw: Math.PI,
        pitch: 0,
        roll: 0,
        speed: 0,
        padX: pad[0],
        padZ: pad[2],
        dropX: pad[0],
        dropZ: pad[2] - 240,
        ropeExtend: 0,
        hp: 340,
        maxHp: 340,
        alive: true,
      });
    }

    // 20 Fast-Ropes (2 ropes per helicopter)
    const ropeGeo = new THREE.CylinderGeometry(0.05, 0.055, 1, 6).translate(0, -0.5, 0);
    this.ropeInst = new THREE.InstancedMesh(
      ropeGeo,
      new THREE.MeshStandardMaterial({ color: 0x3b3328, roughness: 0.92 }),
      HERO_HELI_COUNT * 2,
    );
    this.ropeInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.ropeInst.frustumCulled = false;
    this.root.add(this.ropeInst);

    // 100 Hero Soldiers ("الأبطال") - 1.92m unified stature, sculpted UV faces, 50% helmet / 50% cap & beret, articulated walking legs
    const p2 = getPhase2AssetTextures();
    const pCache = getPhotorealisticCharacterCache();
    const digitalCamoTex = p2.iraqCamoMap || getDigitalCamoTexture();

    const armCurveL = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.22, 1.24, 0.0),
      new THREE.Vector3(-0.23, 1.15, -0.07),
      new THREE.Vector3(-0.195, 1.06, -0.17),
      new THREE.Vector3(-0.15, 1.07, -0.27),
      new THREE.Vector3(-0.115, 1.08, -0.35),
    ]);
    const armCurveR = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.22, 1.24, 0.0),
      new THREE.Vector3(0.23, 1.15, -0.08),
      new THREE.Vector3(0.195, 1.06, -0.175),
      new THREE.Vector3(0.16, 1.07, -0.26),
      new THREE.Vector3(0.14, 1.08, -0.33),
    ]);
    const upperBodyGeo = mergeGeometries([
      new THREE.CylinderGeometry(0.185, 0.175, 0.12, 12).scale(1.08, 1.0, 0.74).translate(0, 0.78, 0).toNonIndexed(),
      new THREE.CylinderGeometry(0.225, 0.175, 0.56, 12).scale(1.08, 1.0, 0.72).translate(0, 1.05, 0).toNonIndexed(),
      new THREE.SphereGeometry(0.082, 9, 7).translate(-0.22, 1.24, 0).toNonIndexed(),
      new THREE.SphereGeometry(0.082, 9, 7).translate(0.22, 1.24, 0).toNonIndexed(),
      new THREE.TubeGeometry(armCurveL, 12, 0.052, 9, false).toNonIndexed(),
      new THREE.TubeGeometry(armCurveR, 12, 0.052, 9, false).toNonIndexed(),
    ], false)!;

    const leftLegGeo = mergeGeometries([
      new THREE.CylinderGeometry(0.098, 0.076, 0.68, 10).translate(-0.11, -0.34, 0).toNonIndexed(),
      new THREE.SphereGeometry(0.076, 8, 6).scale(0.95, 1.05, 0.62).translate(-0.11, -0.32, -0.068).toNonIndexed(),
      new THREE.CylinderGeometry(0.076, 0.086, 0.14, 8).translate(-0.11, -0.65, -0.015).toNonIndexed(),
      new THREE.SphereGeometry(0.072, 7, 6).scale(1.0, 0.68, 1.45).translate(-0.11, -0.67, -0.085).toNonIndexed(),
    ], false)!;
    const rightLegGeo = mergeGeometries([
      new THREE.CylinderGeometry(0.098, 0.076, 0.68, 10).translate(0.11, -0.34, 0).toNonIndexed(),
      new THREE.SphereGeometry(0.076, 8, 6).scale(0.95, 1.05, 0.62).translate(0.11, -0.32, -0.068).toNonIndexed(),
      new THREE.CylinderGeometry(0.076, 0.086, 0.14, 8).translate(0.11, -0.65, -0.015).toNonIndexed(),
      new THREE.SphereGeometry(0.072, 7, 6).scale(1.0, 0.68, 1.45).translate(0.11, -0.67, -0.085).toNonIndexed(),
    ], false)!;

    const armorGeo = mergeGeometries([
      new THREE.CylinderGeometry(0.21, 0.195, 0.44, 10).scale(1.06, 1.0, 0.78).translate(0, 1.06, 0).toNonIndexed(),
      new THREE.SphereGeometry(0.185, 9, 7).scale(1.02, 0.86, 0.52).translate(0, 1.08, -0.076).toNonIndexed(),
      new THREE.CylinderGeometry(0.165, 0.165, 0.13, 8).scale(1.02, 1.0, 0.42).translate(0, 0.96, -0.14).toNonIndexed(),
      new THREE.CylinderGeometry(0.145, 0.155, 0.36, 9).scale(1.04, 1.0, 0.68).translate(0, 1.08, 0.17).toNonIndexed(),
      new THREE.SphereGeometry(0.142, 8, 6).scale(1.04, 0.48, 0.65).translate(0, 1.24, 0.17).toNonIndexed(),
      new THREE.CylinderGeometry(0.045, 0.042, 0.14, 7).scale(1.1, 1.0, 0.65).translate(-0.12, 0.88, -0.18).toNonIndexed(),
      new THREE.CylinderGeometry(0.045, 0.042, 0.14, 7).scale(1.1, 1.0, 0.65).translate(0.12, 0.88, -0.18).toNonIndexed(),
    ], false)!;

    const headGeo = pCache.headGeo.clone().rotateY(Math.PI * 0.5).scale(0.95, 0.95, 0.95).translate(0, 1.49, 0);
    const noseGeo = pCache.noseGeo.clone().rotateY(Math.PI).scale(0.95, 0.95, 0.95).translate(0, 1.482, -0.132);
    const skinHeadHandsGeo = mergeGeometries([
      new THREE.CylinderGeometry(0.056, 0.068, 0.11, 8).translate(0, 1.36, 0).toNonIndexed(),
      headGeo.index ? headGeo.toNonIndexed() : headGeo,
      noseGeo.index ? noseGeo.toNonIndexed() : noseGeo,
      new THREE.SphereGeometry(0.02, 5, 4).scale(0.5, 1.2, 0.8).translate(-0.128, 1.486, 0.01).toNonIndexed(),
      new THREE.SphereGeometry(0.02, 5, 4).scale(0.5, 1.2, 0.8).translate(0.128, 1.486, 0.01).toNonIndexed(),
      new THREE.SphereGeometry(0.046, 7, 6).translate(-0.115, 1.08, -0.35).toNonIndexed(),
      new THREE.SphereGeometry(0.046, 7, 6).translate(0.14, 1.08, -0.33).toNonIndexed(),
    ], false)!;

    const helmetNvgGeo = mergeGeometries([
      new THREE.SphereGeometry(0.166, 12, 9, 0, Math.PI * 2, 0, Math.PI * 0.6).scale(0.94, 1.0, 1.04).translate(0, 1.515, 0.008).toNonIndexed(),
      new THREE.CylinderGeometry(0.032, 0.04, 0.055, 7).rotateX(Math.PI / 2).translate(0, 1.56, -0.155).toNonIndexed(),
      new THREE.TorusGeometry(0.132, 0.01, 5, 12, Math.PI).rotateX(Math.PI * 0.62).translate(0, 1.45, -0.015).toNonIndexed(),
      new THREE.CylinderGeometry(0.02, 0.02, 0.075, 6).rotateX(Math.PI * 0.5).translate(-0.042, 1.55, -0.21).toNonIndexed(),
      new THREE.CylinderGeometry(0.02, 0.02, 0.075, 6).rotateX(Math.PI * 0.5).translate(0.042, 1.55, -0.21).toNonIndexed(),
    ], false)!;

    const hairGeo = pCache.hairCrownGeo.clone().rotateY(Math.PI).scale(0.95, 0.95, 0.95).translate(0, 1.505, 0.01);
    const patrolCapGeo = mergeGeometries([
      hairGeo.index ? hairGeo.toNonIndexed() : hairGeo,
      pCache.patrolCapGeo.clone().rotateY(Math.PI).scale(0.98, 0.98, 0.98).translate(0, 1.59, 0.004).toNonIndexed(),
    ], false)!;
    const beretGeo = mergeGeometries([
      hairGeo.clone().toNonIndexed(),
      pCache.beretGeo.clone().rotateY(Math.PI).rotateZ(-0.14).scale(0.96, 0.96, 0.96).translate(0.01, 1.605, -0.004).toNonIndexed(),
    ], false)!;

    const carbineGeo = mergeGeometries([
      new THREE.BoxGeometry(0.042, 0.068, 0.36).translate(0.11, 1.1, -0.22).toNonIndexed(),
      new THREE.CylinderGeometry(0.02, 0.021, 0.34, 8).rotateX(Math.PI / 2).translate(0.11, 1.135, -0.22).toNonIndexed(),
      new THREE.CylinderGeometry(0.012, 0.014, 0.56, 8).rotateX(Math.PI / 2).translate(0.11, 1.115, -0.62).toNonIndexed(),
      new THREE.CylinderGeometry(0.016, 0.015, 0.06, 8).rotateX(Math.PI / 2).translate(0.11, 1.115, -0.9).toNonIndexed(),
      new THREE.CapsuleGeometry(0.017, 0.08, 4, 6).rotateX(0.32).translate(0.11, 1.03, -0.14).toNonIndexed(),
    ], false)!;
    const woodGuardGeo = mergeGeometries([
      new THREE.CapsuleGeometry(0.022, 0.19, 4, 8).rotateX(Math.PI / 2).scale(0.88, 1.12, 1.0).translate(0.11, 1.115, -0.49).toNonIndexed(),
      new THREE.BoxGeometry(0.034, 0.072, 0.22).rotateX(-0.08).translate(0.11, 1.085, 0.05).toNonIndexed(),
    ], false)!;

    // Unified 1.92m stature
    const HERO_SCALE = 1.15;
    const HERO_HIP_Y = 0.92;
    const HERO_LEG_Y_SCALE = HERO_HIP_Y / 0.72;
    for (const g of [upperBodyGeo, armorGeo, skinHeadHandsGeo, helmetNvgGeo, patrolCapGeo, beretGeo, carbineGeo, woodGuardGeo]) {
      g.scale(HERO_SCALE, HERO_SCALE, HERO_SCALE);
    }
    leftLegGeo.scale(HERO_SCALE, HERO_LEG_Y_SCALE, HERO_SCALE);
    rightLegGeo.scale(HERO_SCALE, HERO_LEG_Y_SCALE, HERO_SCALE);

    const camoMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: digitalCamoTex,
      normalMap: p2.iraqCamoNormal,
      normalScale: new THREE.Vector2(0.42, 0.42),
      roughnessMap: p2.iraqCamoRoughness,
      roughness: 0.8,
    });
    this.upperBodyInst = new THREE.InstancedMesh(upperBodyGeo, camoMat, HERO_SQUAD_COUNT);
    this.leftLegInst = new THREE.InstancedMesh(leftLegGeo, camoMat, HERO_SQUAD_COUNT);
    this.rightLegInst = new THREE.InstancedMesh(rightLegGeo, camoMat, HERO_SQUAD_COUNT);
    this.armorTorsoInst = new THREE.InstancedMesh(
      armorGeo,
      new THREE.MeshStandardMaterial({
        color: 0xc8ba94,
        map: digitalCamoTex,
        normalMap: p2.iraqCamoNormal,
        normalScale: new THREE.Vector2(0.45, 0.45),
        roughness: 0.7,
        metalness: 0.14,
      }),
      HERO_SQUAD_COUNT,
    );
    this.skinHandsInst0 = new THREE.InstancedMesh(skinHeadHandsGeo, pCache.skinMats[0], HERO_SQUAD_COUNT);
    this.skinHandsInst1 = new THREE.InstancedMesh(skinHeadHandsGeo, pCache.skinMats[4], HERO_SQUAD_COUNT);
    this.skinHandsInst2 = new THREE.InstancedMesh(skinHeadHandsGeo, pCache.skinMats[6], HERO_SQUAD_COUNT);
    this.helmetNvgInst = new THREE.InstancedMesh(
      helmetNvgGeo,
      new THREE.MeshStandardMaterial({
        color: 0x262c33,
        normalMap: p2.armorPlateNormal,
        roughness: 0.42,
        metalness: 0.28,
      }),
      HERO_SQUAD_COUNT,
    );
    this.patrolCapInst = new THREE.InstancedMesh(
      patrolCapGeo,
      new THREE.MeshPhysicalMaterial({ color: 0x4f4938, roughness: 0.7, sheen: 0.35 }),
      HERO_SQUAD_COUNT,
    );
    this.beretInst = new THREE.InstancedMesh(
      beretGeo,
      new THREE.MeshPhysicalMaterial({ color: 0x8b151e, roughness: 0.72, sheen: 0.45 }),
      HERO_SQUAD_COUNT,
    );
    this.carbineInst = new THREE.InstancedMesh(
      carbineGeo,
      new THREE.MeshStandardMaterial({ color: 0x161a20, roughness: 0.35, metalness: 0.78 }),
      HERO_SQUAD_COUNT,
    );
    this.woodGuardInst = new THREE.InstancedMesh(
      woodGuardGeo,
      new THREE.MeshStandardMaterial({ color: 0x6b3d22, roughness: 0.68, metalness: 0.08 }),
      HERO_SQUAD_COUNT,
    );
    this.flashInst = new THREE.InstancedMesh(
      new THREE.ConeGeometry(0.1, 0.42, 6).rotateX(-Math.PI * 0.5),
      new THREE.MeshBasicMaterial({
        color: 0xfef08a,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
      20,
    );
    this.dustInst = new THREE.InstancedMesh(
      new THREE.TorusGeometry(4.2, 0.55, 6, 16).rotateX(Math.PI * 0.5),
      new THREE.MeshBasicMaterial({ color: 0xd1b894, transparent: true, opacity: 0.28, depthWrite: false }),
      HERO_HELI_COUNT,
    );

    for (const inst of [
      this.upperBodyInst,
      this.leftLegInst,
      this.rightLegInst,
      this.armorTorsoInst,
      this.skinHandsInst0,
      this.skinHandsInst1,
      this.skinHandsInst2,
      this.helmetNvgInst,
      this.patrolCapInst,
      this.beretInst,
      this.carbineInst,
      this.woodGuardInst,
      this.flashInst,
      this.dustInst,
    ]) {
      inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      inst.frustumCulled = false;
      this.root.add(inst);
    }

    this.resetStaged();
  }

  public resetStaged(): void {
    this.phase = 'staged';
    this.order = 'hold';
    this.phaseTimer = 0;
    this.heroes.length = 0;

    for (let h = 0; h < this.helis.length; h++) {
      const heli = this.helis[h];
      const pad = HERO_HELI_PADS[h] ?? HERO_HELI_PADS[0];
      heli.x = pad[0];
      heli.y = 0.18;
      heli.z = pad[2];
      heli.yaw = Math.PI;
      heli.pitch = 0;
      heli.roll = 0;
      heli.speed = 0;
      heli.ropeExtend = 0;
      heli.hp = 340;
      heli.maxHp = 340;
      heli.alive = true;
      heli.lod.visible = true;
      heli.lod.position.set(pad[0], 0.18, pad[2]);
      heli.lod.rotation.set(0, Math.PI, 0);
    }

    for (let i = 0; i < HERO_SQUAD_COUNT; i++) {
      const heliIdx = Math.floor(i / HEROES_PER_HELI);
      const slotInHeli = i % HEROES_PER_HELI;
      const col = i % 10;
      const row = Math.floor(i / 10);
      const sx = HERO_BASE_STAGING_ORIGIN[0] + (col - 4.5) * 2.2;
      const sz = HERO_BASE_STAGING_ORIGIN[2] + (row - 4.5) * 2.2;
      const sy = getWalkableElevationAt(sx, sz, 0);
      this.heroes.push({
        index: i,
        heliIndex: heliIdx,
        slotInHeli,
        x: sx,
        y: sy,
        z: sz,
        yaw: 0,
        targetX: sx,
        targetZ: sz,
        aboard: false,
        ropingProgress: 1,
        fireCooldown: (i % 6) * 0.08,
        flashTimer: 0,
        walkPhase: i * 0.37,
        moveWeight: 0,
        hp: 120,
        maxHp: 120,
        alive: true,
      });
    }
    this.syncInstances(0);
  }

  public getAliveHeliCount(): number {
    let c = 0;
    for (let h = 0; h < this.helis.length; h++) {
      if (this.helis[h].alive) c++;
    }
    return c;
  }

  public getAliveHeroCount(): number {
    let c = 0;
    for (let i = 0; i < this.heroes.length; i++) {
      if (this.heroes[i].alive) c++;
    }
    return c;
  }

  public applyExplosionDamage(
    px: number,
    py: number,
    pz: number,
    radius: number,
    damage: number,
  ): {
    downedHelis: Array<{ x: number; y: number; z: number }>;
    killedHeroes: number;
  } {
    const downedHelis: Array<{ x: number; y: number; z: number }> = [];
    let killedHeroes = 0;

    const hRadSq = (radius + 6.5) * (radius + 6.5);
    for (let h = 0; h < this.helis.length; h++) {
      const heli = this.helis[h];
      if (!heli.alive) continue;
      const dx = heli.x - px;
      const dy = heli.y - py;
      const dz = heli.z - pz;
      if (dx * dx + dy * dy + dz * dz <= hRadSq) {
        heli.hp = Math.max(0, heli.hp - damage * 2.2);
        if (heli.hp <= 0) {
          heli.alive = false;
          heli.lod.visible = false;
          heli.ropeExtend = 0;
          downedHelis.push({ x: heli.x, y: heli.y, z: heli.z });
          for (let i = 0; i < this.heroes.length; i++) {
            const hr = this.heroes[i];
            if (hr.alive && hr.heliIndex === h && hr.aboard) {
              hr.alive = false;
              hr.hp = 0;
              hr.aboard = false;
              killedHeroes++;
            }
          }
        }
      }
    }

    const sRadSq = (radius + 2.4) * (radius + 2.4);
    for (let i = 0; i < this.heroes.length; i++) {
      const hr = this.heroes[i];
      if (!hr.alive || hr.aboard) continue;
      const dx = hr.x - px;
      const dy = hr.y - py;
      const dz = hr.z - pz;
      if (dx * dx + dy * dy + dz * dz <= sRadSq) {
        hr.hp = Math.max(0, hr.hp - damage * 2.8);
        if (hr.hp <= 0) {
          hr.alive = false;
          killedHeroes++;
        }
      }
    }

    return { downedHelis, killedHeroes };
  }

  public summonSquadron(targetX: number, targetZ: number): void {
    this.dropX = targetX;
    this.dropZ = targetZ;
    this.cmdX = targetX;
    this.cmdZ = targetZ;
    this.phaseTimer = 0;

    for (let h = 0; h < this.helis.length; h++) {
      const heli = this.helis[h];
      const row = Math.floor(h / 5);
      const col = h % 5;
      heli.dropX = targetX + (col - 2) * 24;
      heli.dropZ = targetZ + (row - 0.5) * 24;
    }

    const allAboard = this.heroes.every((hr) => hr.aboard);
    if (allAboard) {
      this.phase = 'fly_to_target';
    } else {
      this.phase = 'fly_to_base';
      for (const hr of this.heroes) {
        const heli = this.helis[hr.heliIndex];
        hr.targetX = heli.padX + (hr.slotInHeli < 5 ? -1.4 : 1.4);
        hr.targetZ = heli.padZ;
      }
    }
  }

  public setOrder(order: HeroOrder, targetX: number, targetZ: number): void {
    this.order = order;
    if (order === 'board') {
      this.cmdX = HERO_BASE_STAGING_ORIGIN[0];
      this.cmdZ = HERO_BASE_STAGING_ORIGIN[2];
      this.phase = 'fly_to_base';
      this.phaseTimer = 0;
      for (const hr of this.heroes) {
        const heli = this.helis[hr.heliIndex];
        hr.targetX = heli.padX + (hr.slotInHeli < 5 ? -1.4 : 1.4);
        hr.targetZ = heli.padZ;
      }
      return;
    }

    if (order === 'dismount') {
      this.dropX = targetX;
      this.dropZ = targetZ;
      this.cmdX = targetX;
      this.cmdZ = targetZ;
      for (let h = 0; h < this.helis.length; h++) {
        const row = Math.floor(h / 5);
        const col = h % 5;
        this.helis[h].dropX = targetX + (col - 2) * 24;
        this.helis[h].dropZ = targetZ + (row - 0.5) * 24;
      }
      if (this.heroes.some((hr) => hr.aboard)) {
        this.phase = 'fly_to_target';
        this.phaseTimer = 0;
      }
      return;
    }

    this.cmdX = targetX;
    this.cmdZ = targetZ;
    const spreadScale = order === 'disperse' ? 2.4 : order === 'hold' ? 0.9 : 1.35;
    for (let i = 0; i < this.heroes.length; i++) {
      const hr = this.heroes[i];
      const slot = computeHeroFastRopeSlot(hr.index, targetX, targetZ, order);
      hr.targetX = targetX + (slot.x - targetX) * spreadScale;
      hr.targetZ = targetZ + (slot.z - targetZ) * spreadScale;
    }
  }

  public recallToBase(): void {
    this.order = 'hold';
    this.dropX = HERO_BASE_STAGING_ORIGIN[0];
    this.dropZ = HERO_BASE_STAGING_ORIGIN[2];
    this.cmdX = HERO_BASE_STAGING_ORIGIN[0];
    this.cmdZ = HERO_BASE_STAGING_ORIGIN[2];
    this.phase = 'fly_to_base';
    this.phaseTimer = 0;
    for (let i = 0; i < this.heroes.length; i++) {
      const hr = this.heroes[i];
      const col = i % 10;
      const row = Math.floor(i / 10);
      hr.targetX = HERO_BASE_STAGING_ORIGIN[0] + (col - 4.5) * 2.2;
      hr.targetZ = HERO_BASE_STAGING_ORIGIN[2] + (row - 4.5) * 2.2;
      hr.fireCooldown = 0.5;
      hr.flashTimer = 0;
    }
  }

  public tick(
    dt: number,
    elapsedSec: number,
    warDeclared: boolean,
    hostiles: ReadonlyArray<HeroHostileTarget>,
    onHeroShot?: (
      sx: number,
      sy: number,
      sz: number,
      target: HeroHostileTarget,
      damage: number,
    ) => void,
  ): void {
    this.phaseTimer += dt;

    // Refresh zero-GC neighbor coordinate buffer for the 10 helicopters
    while (this._heliNeighborScratch.length < this.helis.length) {
      this._heliNeighborScratch.push({ x: 0, z: 0 });
    }
    for (let h = 0; h < this.helis.length; h++) {
      this._heliNeighborScratch[h].x = this.helis[h].x;
      this._heliNeighborScratch[h].z = this.helis[h].z;
    }

    // 1. Update 10 Helicopters with low-altitude flight & rope phases
    let allHelisAtPad = true;
    let allHelisAtDrop = true;
    for (let h = 0; h < this.helis.length; h++) {
      const heli = this.helis[h];
      if (!heli.alive) {
        heli.lod.visible = false;
        heli.ropeExtend = 0;
        continue;
      }
      const spinning = this.phase !== 'staged';
      const rotorRate = spinning ? 24 : 0;
      heli.mainRotor.rotation.y += dt * rotorRate;
      heli.tailRotor.rotation.x += dt * rotorRate * 1.4;
      heli.rotorBlurDisc.visible = spinning;

      if (this.phase === 'staged') {
        heli.y += (0.18 - heli.y) * Math.min(1, dt * 3);
        heli.ropeExtend = Math.max(0, heli.ropeExtend - dt * 2.5);
        heli.pitch *= 0.9;
        heli.roll *= 0.9;
      } else if (this.phase === 'fly_to_base') {
        const res = stepHelicopterKinematics({
          x: heli.x,
          y: heli.y,
          z: heli.z,
          yaw: heli.yaw,
          fwdInput: 0,
          strafeInput: 0,
          climbInput: 0,
          turnInput: 0,
          targetX: heli.padX,
          targetZ: heli.padZ,
          hoverAlt: 12.5,
          autoPilot: true,
          dt,
        });
        heli.x = res.x;
        heli.y = res.y;
        heli.z = res.z;
        heli.yaw = res.yaw;
        heli.pitch = res.pitchTilt;
        heli.roll = res.rollTilt;
        heli.speed = res.speed;
        heli.ropeExtend = Math.max(0, heli.ropeExtend - dt * 2.5);
        if (Math.hypot(heli.padX - heli.x, heli.padZ - heli.z) > 6 || Math.abs(heli.y - 12.5) > 2.2) {
          allHelisAtPad = false;
        }
      } else if (this.phase === 'boarding_ropes') {
        heli.x += (heli.padX - heli.x) * Math.min(1, dt * 2.5);
        heli.z += (heli.padZ - heli.z) * Math.min(1, dt * 2.5);
        heli.y += (12.5 - heli.y) * Math.min(1, dt * 2.5);
        heli.pitch *= 0.88;
        heli.roll *= 0.88;
        heli.ropeExtend = Math.min(1, heli.ropeExtend + dt * 1.8);
      } else if (this.phase === 'fly_to_target') {
        heli.ropeExtend = Math.max(0, heli.ropeExtend - dt * 2.5);
        const res = stepHelicopterKinematics({
          x: heli.x,
          y: heli.y,
          z: heli.z,
          yaw: heli.yaw,
          fwdInput: 0,
          strafeInput: 0,
          climbInput: 0,
          turnInput: 0,
          targetX: heli.dropX,
          targetZ: heli.dropZ,
          hoverAlt: 12.5,
          autoPilot: true,
          dt,
        });
        heli.x = res.x;
        heli.y = res.y;
        heli.z = res.z;
        heli.yaw = res.yaw;
        heli.pitch = res.pitchTilt;
        heli.roll = res.rollTilt;
        heli.speed = res.speed;
        if (Math.hypot(heli.dropX - heli.x, heli.dropZ - heli.z) > 6 || Math.abs(heli.y - 12.5) > 2.4) {
          allHelisAtDrop = false;
        }
      } else if (this.phase === 'fast_rope_insert') {
        heli.x += (heli.dropX - heli.x) * Math.min(1, dt * 3);
        heli.z += (heli.dropZ - heli.z) * Math.min(1, dt * 3);
        heli.y += (12.5 - heli.y) * Math.min(1, dt * 3);
        heli.pitch *= 0.86;
        heli.roll *= 0.86;
        heli.ropeExtend = Math.min(1, heli.ropeExtend + dt * 2.2);
      } else {
        // 'deployed': low-altitude overwatch hover near drop corridor
        const hoverX = heli.dropX + Math.cos(elapsedSec * 0.25 + h) * 14;
        const hoverZ = heli.dropZ + Math.sin(elapsedSec * 0.25 + h) * 14;
        const res = stepHelicopterKinematics({
          x: heli.x,
          y: heli.y,
          z: heli.z,
          yaw: heli.yaw,
          fwdInput: 0,
          strafeInput: 0,
          climbInput: 0,
          turnInput: 0,
          targetX: hoverX,
          targetZ: hoverZ,
          hoverAlt: 17,
          autoPilot: true,
          dt,
        });
        heli.x = res.x;
        heli.y = res.y;
        heli.z = res.z;
        heli.yaw = res.yaw;
        heli.pitch = res.pitchTilt;
        heli.roll = res.rollTilt;
        heli.ropeExtend = Math.max(0, heli.ropeExtend - dt * 2.5);
      }

      if (this.phase === 'fly_to_base' || this.phase === 'fly_to_target' || this.phase === 'deployed') {
        const sepH = applyFormationSeparationForce({
          x: heli.x,
          z: heli.z,
          neighbors: this._heliNeighborScratch,
          selfIndex: h,
          minSpacing: 22,
          maxPush: 7.5 * dt,
        });
        heli.x += sepH.pushX;
        heli.z += sepH.pushZ;
      }
      heli.lod.position.set(heli.x, heli.y, heli.z);
      heli.lod.rotation.set(heli.pitch, heli.yaw, heli.roll);
    }

    if (this.phase === 'fly_to_base' && allHelisAtPad && this.phaseTimer > 0.6) {
      this.phase = 'boarding_ropes';
      this.phaseTimer = 0;
    } else if (this.phase === 'boarding_ropes') {
      let allAboard = true;
      for (const hr of this.heroes) {
        if (!hr.alive) continue;
        const heli = this.helis[hr.heliIndex];
        if (!heli?.alive) continue;
        const sideX = hr.slotInHeli < 5 ? -1.15 : 1.15;
        const ropeX = heli.x + Math.cos(heli.yaw) * sideX;
        const ropeZ = heli.z - Math.sin(heli.yaw) * sideX;
        if (!hr.aboard) {
          const dist = Math.hypot(ropeX - hr.x, ropeZ - hr.z);
          if (dist > 1.8 && hr.ropingProgress >= 0.98) {
            const step = Math.min(dist, 12.5 * dt);
            hr.yaw = Math.atan2(-(ropeX - hr.x), -(ropeZ - hr.z));
            hr.x += ((ropeX - hr.x) / dist) * step;
            hr.z += ((ropeZ - hr.z) / dist) * step;
            hr.y = getWalkableElevationAt(hr.x, hr.z, hr.y);
            hr.walkPhase += dt * 11;
            allAboard = false;
          } else {
            // Climb rope up into helicopter cabin
            hr.x = ropeX;
            hr.z = ropeZ;
            const groundY = getWalkableElevationAt(ropeX, ropeZ, 0);
            hr.ropingProgress = Math.max(0, hr.ropingProgress - dt * 0.58);
            hr.y = groundY + (heli.y - 0.6 - groundY) * (1 - hr.ropingProgress);
            if (hr.ropingProgress <= 0.02) {
              hr.aboard = true;
            } else {
              allAboard = false;
            }
          }
        }
      }
      if (allAboard) {
        this.phase = 'fly_to_target';
        this.phaseTimer = 0;
      }
    } else if (this.phase === 'fly_to_target') {
      for (const hr of this.heroes) {
        if (!hr.alive) continue;
        const heli = this.helis[hr.heliIndex];
        if (!heli?.alive) continue;
        hr.x = heli.x;
        hr.y = heli.y + 0.3;
        hr.z = heli.z;
        hr.ropingProgress = 0;
      }
      if (allHelisAtDrop && this.phaseTimer > 0.6) {
        this.phase = 'fast_rope_insert';
        this.phaseTimer = 0;
      }
    } else if (this.phase === 'fast_rope_insert') {
      let allGrounded = true;
      for (const hr of this.heroes) {
        if (!hr.alive) continue;
        const heli = this.helis[hr.heliIndex];
        if (!heli?.alive) continue;
        const sideX = hr.slotInHeli < 5 ? -1.15 : 1.15;
        const ropeX = heli.x + Math.cos(heli.yaw) * sideX;
        const ropeZ = heli.z - Math.sin(heli.yaw) * sideX;
        const stagger = (hr.slotInHeli % 5) * 0.16;
        if (this.phaseTimer >= stagger && hr.ropingProgress < 1) {
          hr.aboard = false;
          hr.x = ropeX;
          hr.z = ropeZ;
          const groundY = getWalkableElevationAt(ropeX, ropeZ, 0);
          hr.ropingProgress = Math.min(1, hr.ropingProgress + dt * 0.65);
          hr.y = heli.y - 0.5 - (heli.y - 0.5 - groundY) * hr.ropingProgress;
          if (hr.ropingProgress < 1) {
            allGrounded = false;
          } else {
            const slot = computeHeroFastRopeSlot(hr.index, this.dropX, this.dropZ, this.order);
            hr.targetX = slot.x;
            hr.targetZ = slot.z;
          }
        } else if (hr.ropingProgress < 1) {
          hr.x = heli.x;
          hr.y = heli.y + 0.3;
          hr.z = heli.z;
          allGrounded = false;
        }
      }
      if (allGrounded) {
        this.phase = 'deployed';
        this.phaseTimer = 0;
      }
    } else {
      // 'staged' or 'deployed': tactical ground maneuvers & strictly verified target engagement
      while (this._heroNeighborScratch.length < this.heroes.length) {
        this._heroNeighborScratch.push({ x: 0, z: 0 });
      }
      for (let i = 0; i < this.heroes.length; i++) {
        this._heroNeighborScratch[i].x = this.heroes[i].x;
        this._heroNeighborScratch[i].z = this.heroes[i].z;
      }

      for (let i = 0; i < this.heroes.length; i++) {
        const hr = this.heroes[i];
        if (!hr.alive) continue;
        hr.fireCooldown = Math.max(0, hr.fireCooldown - dt);
        hr.flashTimer = Math.max(0, hr.flashTimer - dt);
        if (hr.aboard) continue;

        let destX = hr.targetX;
        let destZ = hr.targetZ;

        // Find confirmed hostile target ONLY during active war (or explicit attack on active threat outside Iraq)
        let bestTarget: HeroHostileTarget | null = null;
        let bestDist = 135;
        if (
          this.phase === 'deployed' &&
          this.order !== 'hold' &&
          this.order !== 'board' &&
          (warDeclared || this.order === 'attack') &&
          hostiles.length > 0
        ) {
          for (let h = 0; h < hostiles.length; h++) {
            const tgt = hostiles[h];
            if (tgt.hp <= 0) continue;
            if (
              !shouldUnitEngageHostileTarget({
                shooterFaction: 'ally',
                targetExists: tgt.isActiveThreat,
                targetX: tgt.x,
                targetZ: tgt.z,
                warActiveOrOrdered: warDeclared,
              })
            ) {
              continue;
            }
            const d = Math.hypot(tgt.x - hr.x, tgt.z - hr.z);
            if (d < bestDist) {
              bestDist = d;
              bestTarget = tgt;
            }
          }
        }

        if (this.order === 'attack' && bestTarget && bestDist > 28) {
          destX = bestTarget.x + ((i % 7) - 3) * 3.4;
          destZ = bestTarget.z + (Math.floor(i / 7) % 5) * 3.4;
        }

        const dx = destX - hr.x;
        const dz = destZ - hr.z;
        const dist = Math.hypot(dx, dz);
        const sepG = applyFormationSeparationForce({
          x: hr.x,
          z: hr.z,
          neighbors: this._heroNeighborScratch,
          selfIndex: i,
          minSpacing: 2.6,
          maxPush: 4.5 * dt,
        });
        if (this.order !== 'hold' && dist > 1.2) {
          const speed = this.order === 'attack' || this.order === 'advance' ? 8.8 : 7.2;
          const step = Math.min(dist, speed * dt);
          hr.x += (dx / dist) * step + sepG.pushX;
          hr.z += (dz / dist) * step + sepG.pushZ;
          hr.y = getWalkableElevationAt(hr.x, hr.z, hr.y);
          const targetYaw = Math.atan2(-dx, -dz);
          let yDiff = targetYaw - hr.yaw;
          while (yDiff > Math.PI) yDiff -= Math.PI * 2;
          while (yDiff < -Math.PI) yDiff += Math.PI * 2;
          hr.yaw += yDiff * Math.min(1, dt * 8.5);
          hr.walkPhase += dt * speed * 1.65;
          hr.moveWeight += (1.0 - hr.moveWeight) * Math.min(1, dt * 8.0);
        } else {
          hr.moveWeight *= Math.max(0, 1 - dt * 8.0);
          if (Math.abs(sepG.pushX) > 0.002 || Math.abs(sepG.pushZ) > 0.002) {
            hr.x += sepG.pushX;
            hr.z += sepG.pushZ;
            hr.y = getWalkableElevationAt(hr.x, hr.z, hr.y);
          }
          if (bestTarget) {
            const targetYaw = Math.atan2(-(bestTarget.x - hr.x), -(bestTarget.z - hr.z));
            let yDiff = targetYaw - hr.yaw;
            while (yDiff > Math.PI) yDiff -= Math.PI * 2;
            while (yDiff < -Math.PI) yDiff += Math.PI * 2;
            hr.yaw += yDiff * Math.min(1, dt * 10.5);
          }
        }

        if (bestTarget && bestDist <= 125 && hr.fireCooldown <= 0 && onHeroShot) {
          hr.fireCooldown = 0.38 + (i % 5) * 0.08;
          hr.flashTimer = 0.06;
          onHeroShot(hr.x, hr.y + 1.25, hr.z, bestTarget, 8);
        }
      }
    }

    this.syncInstances(elapsedSec);
  }

  private syncInstances(elapsedSec: number): void {
    // Sync 20 Fast-Ropes & 10 Rotor-Wash Dust Rings
    for (let h = 0; h < this.helis.length; h++) {
      const heli = this.helis[h];
      const groundY = getWalkableElevationAt(heli.x, heli.z, 0);
      const ropeLen = Math.max(0.01, (heli.y - 0.3 - groundY) * heli.ropeExtend);
      for (let side = 0; side < 2; side++) {
        const idx = h * 2 + side;
        if (!heli.alive || heli.ropeExtend <= 0.02) {
          this.ropeInst.setMatrixAt(idx, this._zeroMat);
        } else {
          const sx = side === 0 ? -1.15 : 1.15;
          this._dummy.position.set(
            heli.x + Math.cos(heli.yaw) * sx,
            heli.y - 0.3,
            heli.z - Math.sin(heli.yaw) * sx,
          );
          this._dummy.rotation.set(0, 0, Math.sin(elapsedSec * 4 + h + side) * 0.03);
          this._dummy.scale.set(1, ropeLen, 1);
          this._dummy.updateMatrix();
          this.ropeInst.setMatrixAt(idx, this._dummy.matrix);
        }
      }

      const agl = heli.y - groundY;
      if (heli.alive && this.phase !== 'staged' && agl < 15.5) {
        const pulse = 0.78 + Math.sin(elapsedSec * 14 + h) * 0.22;
        this._dummy.position.set(heli.x, groundY + 0.16, heli.z);
        this._dummy.rotation.set(0, elapsedSec * 1.4 + h, 0);
        this._dummy.scale.set(pulse, 1, pulse);
        this._dummy.updateMatrix();
        this.dustInst.setMatrixAt(h, this._dummy.matrix);
      } else {
        this.dustInst.setMatrixAt(h, this._zeroMat);
      }
    }

    // Sync 100 Hero Soldiers (articulated walking legs, biomechanical idle breathing, 50% helmet / 50% cap & beret) & Muzzle Flashes
    let bodyCount = 0;
    let skin0Count = 0;
    let skin1Count = 0;
    let skin2Count = 0;
    let helmCount = 0;
    let capCount = 0;
    let beretCount = 0;
    let flashCursor = 0;

    for (let i = 0; i < this.heroes.length; i++) {
      const hr = this.heroes[i];
      if (!hr.alive || hr.aboard) continue;

      const gait = stepHumanGaitBiomechanics(
        {
          walkPhase: hr.walkPhase,
          moveWeight: hr.moveWeight,
          crouchProgress: 0,
          isProne: false,
          collapsed: false,
          elapsedTime: elapsedSec,
          phaseOffset: hr.index * 0.83,
        },
        this._gaitPose,
      );

      this._dummy.position.set(hr.x, hr.y + gait.hipBobY, hr.z);
      this._dummy.rotation.order = 'YXZ';
      this._dummy.rotation.set(
        gait.torsoLeanX,
        hr.yaw + gait.torsoTwistY + gait.headScanY * 0.4,
        gait.torsoRollZ,
      );
      this._dummy.scale.set(1, 1, 1);
      this._dummy.updateMatrix();

      this.upperBodyInst.setMatrixAt(bodyCount, this._dummy.matrix);
      this.armorTorsoInst.setMatrixAt(bodyCount, this._dummy.matrix);
      this.carbineInst.setMatrixAt(bodyCount, this._dummy.matrix);
      this.woodGuardInst.setMatrixAt(bodyCount, this._dummy.matrix);

      // Articulated legs pivoted cleanly at 0.92m hip
      this._legDummy.rotation.order = 'YXZ';
      this._legDummy.position.set(hr.x, hr.y + 0.92 + gait.hipBobY, hr.z);
      this._legDummy.scale.set(1, 1, 1);
      this._legDummy.rotation.set(gait.leftLegX, hr.yaw, 0);
      this._legDummy.updateMatrix();
      this.leftLegInst.setMatrixAt(bodyCount, this._legDummy.matrix);
      this._legDummy.rotation.set(gait.rightLegX, hr.yaw, 0);
      this._legDummy.updateMatrix();
      this.rightLegInst.setMatrixAt(bodyCount, this._legDummy.matrix);

      // Diverse skin textures + tints across all 100 heroes
      const tint = this._skinTints[hr.index % this._skinTints.length];
      const faceBucket = hr.index % 3;
      if (faceBucket === 0) {
        this.skinHandsInst0.setMatrixAt(skin0Count, this._dummy.matrix);
        this.skinHandsInst0.setColorAt(skin0Count, this._color.setHex(tint));
        skin0Count++;
      } else if (faceBucket === 1) {
        this.skinHandsInst1.setMatrixAt(skin1Count, this._dummy.matrix);
        this.skinHandsInst1.setColorAt(skin1Count, this._color.setHex(tint));
        skin1Count++;
      } else {
        this.skinHandsInst2.setMatrixAt(skin2Count, this._dummy.matrix);
        this.skinHandsInst2.setColorAt(skin2Count, this._color.setHex(tint));
        skin2Count++;
      }

      // 50% Tactical Helmet (i % 2 === 0), 25% Military Patrol Cap (i % 4 === 1), 25% Crimson Beret (i % 4 === 3)
      if (hr.index % 2 === 0) {
        this.helmetNvgInst.setMatrixAt(helmCount++, this._dummy.matrix);
      } else if (hr.index % 4 === 1) {
        this.patrolCapInst.setMatrixAt(capCount++, this._dummy.matrix);
      } else {
        this.beretInst.setMatrixAt(beretCount++, this._dummy.matrix);
      }

      bodyCount++;

      if (hr.flashTimer > 0 && flashCursor < 20) {
        this._dummy.position.set(
          hr.x - Math.sin(hr.yaw) * 0.95,
          hr.y + 1.24,
          hr.z - Math.cos(hr.yaw) * 0.95,
        );
        this._dummy.rotation.set(0, hr.yaw, 0);
        this._dummy.scale.set(1, 1, 1);
        this._dummy.updateMatrix();
        this.flashInst.setMatrixAt(flashCursor++, this._dummy.matrix);
      }
    }

    while (flashCursor < 20) {
      this.flashInst.setMatrixAt(flashCursor++, this._zeroMat);
    }

    this.upperBodyInst.count = bodyCount;
    this.leftLegInst.count = bodyCount;
    this.rightLegInst.count = bodyCount;
    this.armorTorsoInst.count = bodyCount;
    this.carbineInst.count = bodyCount;
    this.woodGuardInst.count = bodyCount;
    this.skinHandsInst0.count = skin0Count;
    this.skinHandsInst1.count = skin1Count;
    this.skinHandsInst2.count = skin2Count;
    this.helmetNvgInst.count = helmCount;
    this.patrolCapInst.count = capCount;
    this.beretInst.count = beretCount;

    if (this.skinHandsInst0.instanceColor) this.skinHandsInst0.instanceColor.needsUpdate = true;
    if (this.skinHandsInst1.instanceColor) this.skinHandsInst1.instanceColor.needsUpdate = true;
    if (this.skinHandsInst2.instanceColor) this.skinHandsInst2.instanceColor.needsUpdate = true;

    this.ropeInst.instanceMatrix.needsUpdate = true;
    this.dustInst.instanceMatrix.needsUpdate = true;
    this.upperBodyInst.instanceMatrix.needsUpdate = true;
    this.leftLegInst.instanceMatrix.needsUpdate = true;
    this.rightLegInst.instanceMatrix.needsUpdate = true;
    this.armorTorsoInst.instanceMatrix.needsUpdate = true;
    this.skinHandsInst0.instanceMatrix.needsUpdate = true;
    this.skinHandsInst1.instanceMatrix.needsUpdate = true;
    this.skinHandsInst2.instanceMatrix.needsUpdate = true;
    this.helmetNvgInst.instanceMatrix.needsUpdate = true;
    this.patrolCapInst.instanceMatrix.needsUpdate = true;
    this.beretInst.instanceMatrix.needsUpdate = true;
    this.carbineInst.instanceMatrix.needsUpdate = true;
    this.woodGuardInst.instanceMatrix.needsUpdate = true;
    this.flashInst.instanceMatrix.needsUpdate = true;
  }
}
