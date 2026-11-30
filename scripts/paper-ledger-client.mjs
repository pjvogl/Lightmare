const endpoint = "https://lightmare.pjvogl3.chatgpt.site/api/paper-ledger/";

export function remotePaperLedger({token,siteAccess,request=fetch}) {
  if (!token || !siteAccess) throw Error("Both ledger and private Site credentials are required.");
  async function call(operation,body) {
    const response = await request(endpoint+operation,{
      method:"POST",
      headers:{"Content-Type":"application/json",Authorization:"Bearer "+token,
        "OAI-Sites-Authorization":"Bearer "+siteAccess},
      body:JSON.stringify(body),redirect:"error",signal:AbortSignal.timeout(8000)
    });
    if (!response.ok) throw Error("Paper ledger " + operation + " failed with HTTP " + response.status + ".");
    return response.json();
  }
  return {
    decision:async date=>(await call("decision",{date})).decision,
    claim:intent=>call("claim",intent),
    acknowledge:(clientId,brokerId)=>call("acknowledge",{clientId,brokerId}),
    recordSnapshot:snapshot=>call("snapshot",snapshot)
  };
}
