import { useEffect, useRef, useState } from "react";
import type { Account } from "./api";
import { accountGuideKey, VISITOR_GUIDE_KEY, type GuideScreen } from "./onboarding";

type Tour = { screen:GuideScreen; owner:string|null; index:number; storageKey:string };
export function useOnboarding(screen:GuideScreen,user:Account|null,ready:boolean) {
  const [tour,setTour] = useState<Tour|null>(null);
  const memory = useRef(new Set<string>());
  const userId = user?.id ?? null;
  function seen(key:string) {
    if(memory.current.has(key)) return true;
    try { return localStorage.getItem(key) === "seen"; } catch { return false; }
  }
  function remember(key:string) {
    memory.current.add(key);
    try { localStorage.setItem(key,"seen"); } catch { /* Keep the current session usable when browser storage is blocked. */ }
  }
  useEffect(() => {
    if(!ready) return;
    if(userId || screen !== "home") { remember(VISITOR_GUIDE_KEY); return; }
    if(seen(VISITOR_GUIDE_KEY)) return;
    const timer = window.setTimeout(() => {
      if(seen(VISITOR_GUIDE_KEY)) return;
      remember(VISITOR_GUIDE_KEY);
      setTour({screen:"home",owner:null,index:0,storageKey:VISITOR_GUIDE_KEY});
    },600);
    return () => window.clearTimeout(timer);
  },[ready,screen,userId]);
  useEffect(() => {
    function elsewhere(event:StorageEvent) {
      if(event.newValue === "seen" && event.key === tour?.storageKey) setTour(null);
    }
    window.addEventListener("storage",elsewhere);
    return () => window.removeEventListener("storage",elsewhere);
  },[tour?.storageKey]);
  function registered(account:Account) {
    remember(VISITOR_GUIDE_KEY);
    const key = accountGuideKey(account);
    if(seen(key)) return;
    remember(key);
    setTour({screen:"account",owner:account.id,index:0,storageKey:key});
  }
  function replay() {
    remember(VISITOR_GUIDE_KEY);
    const key = user ? accountGuideKey(user) : VISITOR_GUIDE_KEY;
    remember(key);
    setTour({screen,owner:userId,index:0,storageKey:key});
  }
  function dismiss() { setTour(null); }
  function next(total:number) { setTour(current => current && current.index+1 < total ? {...current,index:current.index+1} : null); }
  const active = ready && tour?.screen === screen && tour.owner === userId ? tour : null;
  return {active,registered,replay,dismiss,next};
}
