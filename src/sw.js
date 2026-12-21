self.addEventListener('push',event=>{
 let d={};try{d=event.data.json()}catch{}
 event.waitUntil(self.registration.showNotification(d.title||'Jitsu Argentina',{body:d.body||'Hay novedades en tus clases.',icon:'/assets/img/sol.svg',data:{url:'/'}}));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 event.waitUntil(clients.openWindow('/'));
});
