'use client';

import { useRef, useState, useEffect, useMemo, Dispatch, SetStateAction } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { PointerLockControls, PerspectiveCamera } from '@react-three/drei';
import * as THREE from 'three';

// --- 1. PROCEDURAL SOUND GENERATOR ---
function playSynthSound(type: 'click' | 'pickup') {
  // This tells TypeScript that webkitAudioContext might exist on window
  const AudioContextClass =
    window.AudioContext ||
    (
      window as typeof window & {
        webkitAudioContext: typeof AudioContext;
      }
    ).webkitAudioContext;

  if (!AudioContextClass) return;
  const ctx = new AudioContextClass();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.connect(gain);
  gain.connect(ctx.destination);

  if (type === 'click') {
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(150, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(600, ctx.currentTime + 0.05);
    gain.gain.setValueAtTime(0.2, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.05);
    osc.start();
    osc.stop(ctx.currentTime + 0.05);
  } else if (type === 'pickup') {
    osc.type = 'sine';
    osc.frequency.setValueAtTime(300, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(1200, ctx.currentTime + 0.2);
    gain.gain.setValueAtTime(0.3, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.2);
    osc.start();
    osc.stop(ctx.currentTime + 0.2);
  }
}

// --- 2. DYNAMIC COOKIE TEXTURE GENERATOR ---
function createFlashlightTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new THREE.Texture(); // Safe fallback if 2D context fails

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, size, size);
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, '#ffffff');
  // gradient.addColorStop(0.7, '#bbbbbb');
  gradient.addColorStop(0.5, '#aaaaaa'); // Smooth out center falloff
  gradient.addColorStop(1, '#000000');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

// Explicit definition for allowed keys to solve indexing errors
type MovementKeys = { w: boolean; a: boolean; s: boolean; d: boolean };

interface PlayerControllerProps {
  battery: number;
  setBattery: Dispatch<SetStateAction<number>>; // Correct React state dispatch type signature
  setIsAimingAtBattery: (aim: boolean) => void;
  hasBatteryItem: boolean;
  isLocked: boolean;
}

// --- 3. FIRST-PERSON CONTROLLER ENGINE ---
function PlayerController({
  battery,
  setBattery,
  setIsAimingAtBattery,
  hasBatteryItem,
  isLocked,
}: PlayerControllerProps) {
  const bodyRef = useRef<THREE.Group | null>(null); // Acts as the player's physical feet/body position
  const lightRef = useRef<THREE.SpotLight | null>(null);
  const targetRef = useRef<THREE.Object3D | null>(null);
  const groupRef = useRef<THREE.Group | null>(null); // Flashlight holder for sway/bobbing

  const [isOn, setIsOn] = useState(true);
  const cookieTex = useMemo(() => createFlashlightTexture(), []);
  const { camera, raycaster, scene } = useThree();

  // Track key tracking states reactively for locomotion calculations
  const keys = useRef<MovementKeys>({ w: false, a: false, s: false, d: false });

  // Track continuous target look values to compute momentum-driven look lag/sway
  const previousRotation = useRef(new THREE.Euler());

  useEffect(() => {
    if (lightRef.current && targetRef.current) {
      lightRef.current.target = targetRef.current;
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === 'f') {
        playSynthSound('click');
        setIsOn((prev) => !prev);
      }
      if (k in keys.current) {
        keys.current[k as keyof MovementKeys] = true;
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k in keys.current) {
        keys.current[k as keyof MovementKeys] = false;
      }
    };

    // CRITICAL FIX: Listening to 'document' instead of 'window' prevents
    // PointerLockControls from swallowing/stuttering key registers.
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('keyup', handleKeyUp);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('keyup', handleKeyUp);
    };

    // window.addEventListener('keydown', handleKeyDown);
    // window.addEventListener('keyup', handleKeyUp);
    // return () => {
    //   window.removeEventListener('keydown', handleKeyDown);
    //   window.removeEventListener('keyup', handleKeyUp);
    // };
  }, []);

  useFrame((state) => {
    if (!isLocked) return;
    const delta = Math.min(state.clock.getDelta(), 0.1); // Cap delta to prevent movement spikes
    const time = state.clock.getElapsedTime();

    // A. WASD PLAYER MOVEMENT PHYSICS via Body Group
    if (bodyRef.current) {
      const moveSpeed = 500 * delta;

      // We read rotation from the camera, but apply directional vectors directly to our moving root body
      const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);

      // Flatten flight mechanics vector calculations so user sticks to the floor grid
      forward.y = 0;
      forward.normalize();
      right.y = 0;
      right.normalize();

      if (keys.current.w) {
        console.log('key:w');
        bodyRef.current.position.addScaledVector(forward, moveSpeed);
        console.log('position:', bodyRef.current.position);
      }
      if (keys.current.s) {
        console.log('key:s');

        bodyRef.current.position.addScaledVector(forward, -moveSpeed);
      }
      if (keys.current.d) {
        console.log('key:d');
        bodyRef.current.position.addScaledVector(right, moveSpeed);
      }
      if (keys.current.a) {
        console.log('key:a');
        bodyRef.current.position.addScaledVector(right, -moveSpeed);
      }
    }

    // B. BATTERY & FLICKER MANAGEMENT
    if (lightRef.current) {
      if (!isOn || battery <= 0) {
        lightRef.current.visible = false;
      } else {
        lightRef.current.visible = true;
        setBattery((prev) => Math.max(0, prev - delta * 150)); // Drains ~0.25% per sec; 150=60 from fps * 2.5

        const baseIntensity = 65;
        if (battery < 30) {
          const rand = Math.random();
          if (rand > 0.88) lightRef.current.intensity = 0;
          else if (rand > 0.65) lightRef.current.intensity = baseIntensity * 0.15;
          else lightRef.current.intensity = baseIntensity * (battery / 30);
        } else {
          lightRef.current.intensity = baseIntensity;
        }
      }
    }

    // C. WEIGHTY FLASHLIGHT BOBBING & SWAY
    if (groupRef.current) {
      const isWalking = keys.current.w || keys.current.s || keys.current.a || keys.current.d;

      // Compute movement speed multipliers for animations
      const bobFreq = isWalking ? 10.0 : 1.5; // Speeds up step cycles if walking
      const bobAmpX = isWalking ? 0.04 : 0.005; // Side-to-side breathing/sway scale
      const bobAmpY = isWalking ? 0.05 : 0.008; // Up-and-down drop scale

      // Generate localized mathematical movement wave paths
      const bobX = Math.sin(time * bobFreq) * bobAmpX;
      const bobY = Math.cos(time * bobFreq * 2) * bobAmpY;

      // Compute rotational speed velocity changes to determine looking drag
      const deltaRotX = camera.rotation.x - previousRotation.current.x;
      const deltaRotY = camera.rotation.y - previousRotation.current.y;

      // Save current frame matrices down for next cycle analysis comparisons
      previousRotation.current.copy(camera.rotation);

      // Apply lerp (Linear Interpolation) to drag positions for mechanical weight feel
      groupRef.current.position.x = THREE.MathUtils.lerp(
        groupRef.current.position.x,
        bobX - deltaRotY * 0.4,
        0.1,
      );
      groupRef.current.position.y = THREE.MathUtils.lerp(
        groupRef.current.position.y,
        bobY + deltaRotX * 0.4,
        0.1,
      );
    }

    // D. RE-ALIGN RAYCASTER TO CENTRAL CAM HORIZON
    raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
    const intersects = raycaster.intersectObjects(scene.children, true);
    const foundBattery = intersects.some((hit) => {
      let node: THREE.Object3D | null = hit.object;
      while (node) {
        if (node.name === 'battery-pickup-target') return true;
        node = node.parent;
      }
      return false;
    });
    setIsAimingAtBattery(foundBattery && hasBatteryItem);
  });

  return (
    /* We place our initial starting coordinates here on the body group wrapper */
    <group ref={bodyRef} position={[0, 0, 5]}>
      {/* The camera height is local relative to the body group (1.6 units up) */}
      <PerspectiveCamera makeDefault position={[0, 1.6, 0]} />
      {/* Light rig group is parent-nested inside the camera element view loop */}
      <primitive object={camera}>
        <group ref={groupRef}>
          {/* Offset the flashlight relative to the center of the camera (held in right hand) */}
          <spotLight
            ref={lightRef}
            position={[0.3, -0.25, -0.1]}
            angle={Math.PI / 4.5} // Widened beam to increase view area
            penumbra={0.6}
            distance={40} // Throws light significantly further down the room
            decay={1.2} // Softened spatial drop-off decay
            color="#fffce8"
            castShadow
            shadow-mapSize={1024}
            map={cookieTex}
          />
          {/* Target marker anchor slightly extended out in front of the lens path */}
          <object3D ref={targetRef} position={[0.3, -0.25, -2]} />
        </group>
      </primitive>
    </group>
  );
}

// --- 4. 3D BATTERY MODEL ---
function BatteryModel({ position }: { position: [number, number, number] }) {
  return (
    <group position={position} name="battery-pickup-target">
      <mesh castShadow position={[0, 0.25, 0]}>
        <cylinderGeometry args={[0.12, 0.12, 0.4, 16]} />
        <meshStandardMaterial color="#1e272e" metalness={0.7} roughness={0.3} />
      </mesh>
      <mesh position={[0, 0.25, 0]}>
        <cylinderGeometry args={[0.122, 0.122, 0.2, 16]} />
        <meshStandardMaterial color="#ffd32a" emissive="#ffd32a" emissiveIntensity={0.3} />
      </mesh>
    </group>
  );
}

// --- 5. CORE WORLD SCENE ---
export default function GameWorld({
  isEnter,
  setIsEnter,
}: {
  isEnter: boolean;
  setIsEnter: (val: boolean) => void;
}) {
  const [battery, setBattery] = useState(100);
  const [hasBatteryItem, setHasBatteryItem] = useState(true);
  const [isAimingAtBattery, setIsAimingAtBattery] = useState(false);
  const [isLocked, setIsLocked] = useState(false);

  useEffect(() => {
    const handleActionKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'e' && isAimingAtBattery && hasBatteryItem) {
        playSynthSound('pickup');
        setBattery(100);
        setHasBatteryItem(false);
        setIsAimingAtBattery(false);
      }
    };
    // FIX: Switched tracking interaction key to 'document' here too
    document.addEventListener('keydown', handleActionKey);
    return () => document.removeEventListener('keydown', handleActionKey);
    // window.addEventListener('keydown', handleActionKey);
    // return () => window.removeEventListener('keydown', handleActionKey);
  }, [isAimingAtBattery, hasBatteryItem]);

  useEffect(() => {
    const handlePointerLockError = () => {
      console.log('Pointer lock request timed out or throttled by browser security policy.');
    };

    document.addEventListener('pointerlockerror', handlePointerLockError);
    return () => document.removeEventListener('pointerlockerror', handlePointerLockError);
  }, []);

  return (
    <div
      className="game-world-container" // game-world-container to isolate clicking scope
      style={{ width: '100%', height: '100%', background: '#010101', position: 'relative' }}
    >
      {/* Reticle UI Element */}
      {isLocked && (
        <div
          style={{
            position: 'absolute',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            width: '6px',
            height: '6px',
            borderRadius: '50%',
            zIndex: 10,
            pointerEvents: 'none',
            background: isAimingAtBattery ? '#00ffcc' : 'rgba(255,255,255,0.4)',
            boxShadow: isAimingAtBattery ? '0 0 10px #00ffcc' : 'none',
          }}
        />
      )}

      {/* Direct UI overlay click blocker for clean lock initialization */}
      {!isLocked &&
        (!isEnter ? (
          <div className="relative z-20 flex h-full w-full flex-col items-center justify-center bg-black">
            <button
              className="flex h-full w-full flex-col items-center justify-center gap-8"
              onClick={() => setIsEnter(true)}
            >
              <h1 className="text-6xl font-bold text-white text-shadow-md text-shadow-neutral-300">
                WELCOME
              </h1>
              <p className="text-white opacity-80">Click anywhere to proceed</p>
            </button>
          </div>
        ) : (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: 'rgba(0, 0, 0, 0.7)',
              zIndex: 20,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'center',
              alignItems: 'center',
              color: 'white',
              fontFamily: 'sans-serif',
            }}
          >
            <h2 style={{ marginBottom: '8px' }}>Game Paused</h2>
            <p style={{ opacity: 0.8, marginBottom: '24px' }}>
              Click anywhere on the screen to resume playing
            </p>
            {!hasBatteryItem && (
              <button
                style={{
                  padding: '10px 20px',
                  fontSize: '14px',
                  cursor: 'pointer',
                  background: '#ffd32a',
                  border: 'none',
                  borderRadius: '4px',
                  fontWeight: 'bold',
                  color: '#111',
                }}
                onClick={(e) => {
                  e.stopPropagation(); // Stop Canvas click event from fighting lock cycle
                  setHasBatteryItem(true);
                }}
              >
                Respawn Battery Item
              </button>
            )}
          </div>
        ))}

      {isAimingAtBattery && hasBatteryItem && isLocked && (
        <div
          style={{
            position: 'absolute',
            top: '55%',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 10,
            color: '#00ffcc',
            fontFamily: 'sans-serif',
            fontWeight: 'bold',
          }}
        >
          Press [E] to Take Battery
        </div>
      )}

      {/* Primary HUD Overlay */}
      <div
        style={{
          position: 'absolute',
          bottom: 30,
          left: 30,
          zIndex: 10,
          color: 'white',
          fontFamily: 'sans-serif',
          pointerEvents: 'none',
        }}
      >
        <p style={{ margin: '0 0 12px 0', fontSize: '13px', opacity: 0.8 }}>
          Move: <strong>[W, A, S, D]</strong> | Flashlight: <strong>[F]</strong> | Unlock Mouse:{' '}
          <strong>[ESC]</strong>
        </p>
        <div
          style={{
            width: '180px',
            height: '8px',
            border: '1px solid white',
            background: 'rgba(0,0,0,0.5)',
          }}
        >
          <div
            style={{
              width: `${battery}%`,
              height: '100%',
              background: battery > 30 ? '#4cd137' : '#e84118',
            }}
          />
        </div>
        <span style={{ fontSize: '11px', letterSpacing: '1px' }}>
          BATTERY: {Math.round(battery)}%
        </span>
      </div>

      <Canvas shadows>
        {/* State listener bindings avoid immediate consecutive initialization errors */}
        <PointerLockControls
          selector=".game-world-container"
          onLock={() => setIsLocked(true)}
          onUnlock={() => setIsLocked(false)}
        />

        <PlayerController
          battery={battery}
          setBattery={setBattery}
          setIsAimingAtBattery={setIsAimingAtBattery}
          hasBatteryItem={hasBatteryItem}
          isLocked={isLocked}
        />

        {hasBatteryItem && <BatteryModel position={[0, -0.5, 1]} />}

        {/* Subtle grid references on the floor to orient the user's view direction */}
        <gridHelper args={[40, 40, '#333333', '#111111']} position={[0, -0.49, 0]} />

        {/* Environment Obstacles */}
        <mesh position={[2, 0.5, -2]} castShadow receiveShadow>
          <boxGeometry args={[1, 2, 1]} />
          <meshStandardMaterial color="#222" roughness={0.5} />
        </mesh>
        <mesh position={[-3, 0.5, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[0.5, 0.5, 2, 16]} />
          <meshStandardMaterial color="#2a2a2a" roughness={0.6} />
        </mesh>

        {/* Room Boundaries */}
        <mesh position={[0, 1.5, -6]} receiveShadow>
          <boxGeometry args={[16, 4, 0.5]} />
          <meshStandardMaterial color="#1a1a1a" roughness={0.8} />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.5, 0]} receiveShadow>
          <planeGeometry args={[40, 40]} />
          <meshStandardMaterial color="#0c0c0c" roughness={0.9} />
        </mesh>

        {/* Ambient base lighting raised slightly to give shape definitions in the dark */}
        <ambientLight intensity={0.06} />
      </Canvas>
    </div>
  );
}
