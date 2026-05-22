'use client';
import GameWorld from '@/global/components/first-person-scene';
import { useState } from 'react';
export default function Home() {
  const [isEnter, setIsEnter] = useState(false);
  return (
    <div className="flex h-screen w-full flex-1 flex-col items-center justify-center bg-zinc-50 font-sans dark:bg-black">
      <main className="flex h-[80vh] w-[80%] items-center justify-between rounded-[30px] bg-blue-500 p-2 sm:items-start dark:bg-black">
        <div className="flex h-full w-full overflow-hidden rounded-[22px]">
          <GameWorld isEnter={isEnter} setIsEnter={setIsEnter} />
        </div>
      </main>
    </div>
  );
}
