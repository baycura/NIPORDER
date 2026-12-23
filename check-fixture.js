import { PARIS_STORE_ID as paris, DONER_STORE_ID as kitchen } from "./src/lib/stores.js";
const staff={id:"operator",role:location.search.includes("adminTest=1")?"admin":"parttime",name:"Test",is_active:true,store_ids:[paris,kitchen]};
const admin=staff.role==="admin";
export const useAuth = ()=>({session:{user:{id:"unit"}},staffUser:staff,isAdmin:admin,isManager:admin,isWaiter:!admin,isParttime:!admin,isCashier:!admin,isKitchen:false,isViewer:false,yetkiler:[],yetkiVar:()=>false,loading:false,signOut:async()=>{}});
export function AuthProvider({children}){return children}
export const zamanAsimiliFetch=async()=>{throw Error("Network disabled")},hataMetni=()=> "Unavailable";
const now=new Date().toISOString(), day="2026-12-25";
const stores=[{id:paris,slug:"paris",name:"Paris"},{id:kitchen,slug:"doner",name:"Mutfak"}];
const item={id:"item1",order_id:"ticket",product_id:"p",product_name:"Test soda",quantity:4,odenen_adet:0,final_price:120,product_price:120,store_id:paris,created_at:now};
const items=[item];
const ticket={id:"ticket",table_id:"t",origin_store_id:paris,total:480,status:"open",created_at:now,customer_name:"Test 1",customer_id:null,use_points:false,staff_id:staff.id,order_items:items,stores:stores[0]};
const tasks=[1,2,3].map((id,i)=>({id,title:"Demo iş "+id,store_id:paris,created_at:now,updated_at:now,done:false,assigned_to:i===2?[staff.id]:[]}));
const data={stores,staff:[staff,{...staff,id:"test-2",name:"Evening"}],tasks,nip_service_week:[{weekday:5,am:"Test A",pm:"Test B",extra:"Test C",days_off:[]}],orders:[ticket],order_items:items,products:[{id:"p",name:"Test soda",category_id:"s",store_id:paris,is_available:true,price:120}],categories:[{id:"s",name:"Bar",store_id:paris}],cafe_tables:[{id:"t",name:"T1",store_id:paris}],customers:[{id:"c",name:"Test Member",points:0,outstanding_balance:0}]};
const results={nip_kasa_gunu:day,kasa_gun_ozeti:[{isletme_gunu:day,kart:300,nakit:200,online:0,havale:0,acilis:100,beklenen:300,nakit_gider:0,gider_adet:0,acik_bugun_adet:0,acik_bugun_tutar:0,acik_eski_tutar:0,eksik_tutar:0,acik_eski_adet:0,eksik_adet:0}],nip_kasa_durumu:[{isletme_gunu:day,sayildi:false,hareket:true,yeniden:false}],nip_gunluk_satis:[{gun:day,ciro:480,adet:4,siparis:1}],nip_urun_satis:[{urun:"Test soda",ciro:480,adet:4}]};
function query(table){
 let rows=[...(data[table]||[])],patch=null,single=false;
 const api=new Proxy({}, {get(target,prop){
   if(prop==="then")return (resolve,reject)=>{
     if(patch && table==="tasks") rows.forEach(x=>{Object.assign(x,patch,{done_by:patch.done?staff.id:null,done_at:patch.done?now:null})});
     return Promise.resolve({data:structuredClone(single?rows[0]||null:rows),error:null,count:rows.length}).then(resolve,reject);
   };
   return (a,b)=>{
     if(prop==="eq" && (table==="tasks"||a==="id"||a==="order_id"))rows=rows.filter(row=>row[a]===b);
     if(prop==="neq" && a==="id")rows=rows.filter(x=>x.id!==b);
     if(prop==="update")patch=a;
     if(prop==="maybeSingle"||prop==="single")single=true;
     return api;
   };
 }});
 return api;
}
export const supabase={
 from:query,rpc:async(name)=>({data:results[name]??[],error:null}),auth:{onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),getSession:async()=>({data:{session:null}})},
 channel:()=>query("mock"),removeChannel:()=>{},storage:{from:()=>({getPublicUrl:()=>({data:{publicUrl:""}})})}
};
