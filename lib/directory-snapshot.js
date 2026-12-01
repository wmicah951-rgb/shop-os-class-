// Seed directory data (fake demo records) used when the database can't be reached. Generated from the demo DB.
export const DIRECTORY_SNAPSHOT = {
 "shopAddress": "1450 Industrial Blvd, Oakland, CA 94601",
 "clients": [
  {
   "id": 1,
   "name": "Alicia Chen",
   "phone": "•••-0182",
   "email": "a•••@northbeach.io",
   "city": "San Francisco, CA",
   "since": 1794522837899
  },
  {
   "id": 2,
   "name": "Marcus Holloway",
   "phone": "•••-0148",
   "email": "m•••@oaklandracing.co",
   "city": "Oakland, CA",
   "since": 1794522837899
  },
  {
   "id": 3,
   "name": "Priya Raman",
   "phone": "•••-0177",
   "email": "p•••@ramaneng.com",
   "city": "San Jose, CA",
   "since": 1794522837899
  },
  {
   "id": 4,
   "name": "Tomás Vega",
   "phone": "•••-0119",
   "email": "t•••@vegabuilds.net",
   "city": "Walnut Creek, CA",
   "since": 1794522837899
  },
  {
   "id": 5,
   "name": "Hannah Ueda",
   "phone": "•••-0163",
   "email": "h•••@bayareacommute.com",
   "city": "Palo Alto, CA",
   "since": 1794522837899
  },
  {
   "id": 6,
   "name": "Jordan Salinas",
   "phone": "•••-0194",
   "email": "j•••@redwoodtrails.org",
   "city": "Santa Rosa, CA",
   "since": 1794522837899
  },
  {
   "id": 7,
   "name": "Roberto Espinoza",
   "phone": "•••-0237",
   "email": "r•••@baytide.net",
   "city": "Oakland, CA",
   "since": 1794522837899
  }
 ],
 "vehicles": [
  {
   "id": 1,
   "clientId": 1,
   "year": 2022,
   "make": "Ducati",
   "model": "Monster 937"
  },
  {
   "id": 2,
   "clientId": 2,
   "year": 2019,
   "make": "Yamaha",
   "model": "MT-09"
  },
  {
   "id": 3,
   "clientId": 3,
   "year": 2024,
   "make": "Honda",
   "model": "Africa Twin"
  },
  {
   "id": 4,
   "clientId": 4,
   "year": 2017,
   "make": "Harley-Davidson",
   "model": "Street Bob"
  },
  {
   "id": 5,
   "clientId": 5,
   "year": 2023,
   "make": "BMW",
   "model": "R 1250 GS"
  },
  {
   "id": 6,
   "clientId": 6,
   "year": 2021,
   "make": "Kawasaki",
   "model": "KLR 650"
  },
  {
   "id": 7,
   "clientId": 1,
   "year": 2018,
   "make": "Triumph",
   "model": "Street Triple RS"
  },
  {
   "id": 8,
   "clientId": 7,
   "year": 2020,
   "make": "Can-Am",
   "model": "Outlander 650"
  },
  {
   "id": 9,
   "clientId": 2,
   "year": 2016,
   "make": "KTM",
   "model": "690 Duke"
  },
  {
   "id": 10,
   "clientId": 5,
   "year": 2022,
   "make": "Suzuki",
   "model": "V-Strom 1050"
  }
 ],
 "jobs": [
  {
   "ticket": "WO-100482",
   "clientId": 1,
   "vehicleId": 1,
   "mechanicId": 1,
   "status": "in_progress",
   "estimate": 612,
   "paid": 0,
   "hours": 3,
   "created": 1794350038040,
   "done": null
  },
  {
   "ticket": "WO-100483",
   "clientId": 2,
   "vehicleId": 2,
   "mechanicId": 3,
   "status": "awaiting_customer_approval",
   "estimate": 320,
   "paid": 0,
   "hours": 2.5,
   "created": 1794494038040,
   "done": null
  },
  {
   "ticket": "WO-100484",
   "clientId": 3,
   "vehicleId": 3,
   "mechanicId": 2,
   "status": "waiting_on_parts",
   "estimate": 285,
   "paid": 0,
   "hours": 0.5,
   "created": 1794177238040,
   "done": null
  },
  {
   "ticket": "WO-100485",
   "clientId": 4,
   "vehicleId": 4,
   "mechanicId": 4,
   "status": "ready_for_pickup",
   "estimate": 548,
   "paid": 0,
   "hours": 3,
   "created": 1794414838040,
   "done": 1794521038040
  },
  {
   "ticket": "WO-100486",
   "clientId": 5,
   "vehicleId": 5,
   "mechanicId": 1,
   "status": "received",
   "estimate": 0,
   "paid": 0,
   "hours": 0,
   "created": 1794515638040,
   "done": null
  },
  {
   "ticket": "WO-100487",
   "clientId": 6,
   "vehicleId": 6,
   "mechanicId": 3,
   "status": "in_progress",
   "estimate": 1240,
   "paid": 0,
   "hours": 3.5,
   "created": 1794443638040,
   "done": null
  },
  {
   "ticket": "WO-100481",
   "clientId": 1,
   "vehicleId": 7,
   "mechanicId": 4,
   "status": "picked_up_and_paid",
   "estimate": 920,
   "paid": 1058,
   "hours": 6,
   "created": 1794263638040,
   "done": 1794504838040
  },
  {
   "ticket": "WO-100480",
   "clientId": 3,
   "vehicleId": 3,
   "mechanicId": 4,
   "status": "picked_up_and_paid",
   "estimate": 295,
   "paid": 295,
   "hours": 1,
   "created": 1793745238040,
   "done": 1793831638040
  },
  {
   "ticket": "WO-100488",
   "clientId": 7,
   "vehicleId": 8,
   "mechanicId": 2,
   "status": "parts_ordered",
   "estimate": 185,
   "paid": 0,
   "hours": 1.5,
   "created": 1794436438040,
   "done": null
  },
  {
   "ticket": "WO-100489",
   "clientId": 2,
   "vehicleId": 9,
   "mechanicId": 1,
   "status": "work_complete",
   "estimate": 480,
   "paid": 0,
   "hours": 3,
   "created": 1794350038040,
   "done": 1794519238040
  },
  {
   "ticket": "WO-100490",
   "clientId": 5,
   "vehicleId": 10,
   "mechanicId": 3,
   "status": "parts_arrived",
   "estimate": 395,
   "paid": 0,
   "hours": 2.5,
   "created": 1794263638040,
   "done": null
  }
 ],
 "appointments": [
  {
   "id": 1,
   "clientId": 2,
   "vehicleId": 2,
   "mechanicId": 3,
   "at": 1794493800000,
   "minutes": 60,
   "type": "drop_off",
   "notes": "Drop-off for tire wear inspection.",
   "status": "confirmed"
  },
  {
   "id": 2,
   "clientId": 3,
   "vehicleId": 3,
   "mechanicId": 2,
   "at": 1794501000000,
   "minutes": 90,
   "type": "diagnostic",
   "notes": "Full diagnostic on intermittent ABS fault.",
   "status": "confirmed"
  },
  {
   "id": 3,
   "clientId": 4,
   "vehicleId": 4,
   "mechanicId": 4,
   "at": 1794511800000,
   "minutes": 30,
   "type": "pickup",
   "notes": "Customer pickup, service review.",
   "status": "confirmed"
  },
  {
   "id": 4,
   "clientId": 5,
   "vehicleId": 5,
   "mechanicId": 1,
   "at": 1794583800000,
   "minutes": 120,
   "type": "service",
   "notes": "Clutch teardown — block out 2 hr bay time.",
   "status": "pending"
  },
  {
   "id": 5,
   "clientId": 6,
   "vehicleId": 6,
   "mechanicId": 3,
   "at": 1794670200000,
   "minutes": 60,
   "type": "consultation",
   "notes": "Adventure suspension setup consult.",
   "status": "pending"
  },
  {
   "id": 6,
   "clientId": 1,
   "vehicleId": 1,
   "mechanicId": 1,
   "at": 1794756600000,
   "minutes": 45,
   "type": "diagnostic",
   "notes": "Follow-up after stall fix.",
   "status": "confirmed"
  },
  {
   "id": 7,
   "clientId": 7,
   "vehicleId": 8,
   "mechanicId": 2,
   "at": 1794850200000,
   "minutes": 60,
   "type": "service",
   "notes": "Can-Am brake job after parts arrive.",
   "status": "pending"
  }
 ],
 "time": [
  {
   "mechanicId": 1,
   "ticket": "WO-100482",
   "start": 1794378838040,
   "end": 1794384238040
  },
  {
   "mechanicId": 4,
   "ticket": "WO-100481",
   "start": 1794378838040,
   "end": 1794393238040
  },
  {
   "mechanicId": 1,
   "ticket": "WO-100489",
   "start": 1794382438040,
   "end": 1794387838040
  },
  {
   "mechanicId": 3,
   "ticket": "WO-100487",
   "start": 1794450838040,
   "end": 1794458038040
  },
  {
   "mechanicId": 4,
   "ticket": "WO-100481",
   "start": 1794465238040,
   "end": 1794472438040
  },
  {
   "mechanicId": 1,
   "ticket": "WO-100482",
   "start": 1794501238040,
   "end": 1794508438040
  },
  {
   "mechanicId": 3,
   "ticket": "WO-100487",
   "start": 1794504838040,
   "end": 1794510238040
  },
  {
   "mechanicId": 1,
   "ticket": "WO-100489",
   "start": 1794512038040,
   "end": 1794517438040
  }
 ]
};
