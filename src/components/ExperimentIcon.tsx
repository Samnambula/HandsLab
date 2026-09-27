const numbers: Record<string, string> = {volcano:"01",lava:"02",coin:"03",ink:"04",rainbow:"05","lemon-battery":"06",compass:"07",egg:"08",greenhouse:"09",static:"10","robot-code":"11","bridge-lab":"12"};

export default function ExperimentIcon({id}:{id:string}) {
  return <svg viewBox="0 0 56 56" width="42" height="42" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.3"><path d="M7 7h42v42H7zM7 17h42M18 7v10"/><text x="28" y="37" textAnchor="middle" stroke="none" fill="currentColor" fontFamily="Georgia,serif" fontSize="22">{numbers[id]??"HL"}</text></svg>;
}
