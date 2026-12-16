// Original Academy diagrams. Labels are fixed and the SVGs are never supplied by a provider.
const frame=(title,body)=>'<svg viewBox="0 0 560 220" role="img" aria-label="'+title+'" xmlns="http://www.w3.org/2000/svg"><rect width="560" height="220" rx="12" fill="#f1f7f4"/>'+body+'</svg>';
const label=(x,y,t,size=16)=>'<text x="'+x+'" y="'+y+'" text-anchor="middle" font-family="system-ui,sans-serif" font-size="'+size+'" fill="#183d48">'+t+'</text>';
const box=(x,y,w,h)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="9" fill="#d7eae2" stroke="#367d79" stroke-width="2"/>';
const arrow=(x,y)=>'<path d="M'+x+' '+y+'h27m-8 -7 8 7-8 7" fill="none" stroke="#367d79" stroke-width="3" stroke-linecap="round"/>';
const atom=(x,y,r,c)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+c+'" stroke="#183d48" stroke-width="1.5"/>';
const water=(x,y)=>atom(x,y,16,'#e38c6a')+atom(x-16,y+15,10,'#d7eae2')+atom(x+16,y+15,10,'#d7eae2');
export const UNIT_VISUALS=Object.freeze({
  evidence:{title:'Observations and possible evidence',description:'A precipitate or gas can suggest formation of a new substance. Other causes must be considered.',svg:frame('Chemical reaction observations',
    label(280,28,'Observe, then interpret',20)+box(20,52,160,120)+box(200,52,160,120)+box(380,52,160,120)+
    label(100,91,'New solid',17)+label(100,132,'precipitate?',14)+label(280,91,'Gas bubbles',17)+label(280,132,'gas formation?',14)+label(460,91,'Melting',17)+label(460,132,'state change',14)+label(280,202,'Check whether a new substance formed.',14))},
  types:{title:'Reaction patterns',description:'Synthesis combines substances and decomposition separates a compound into products.',svg:frame('Synthesis and decomposition patterns',
    label(280,30,'Compare reactants and products',19)+box(22,53,246,120)+box(292,53,246,120)+
    label(145,85,'Synthesis',17)+label(145,128,'A + B → AB',20)+label(415,85,'Decomposition',17)+label(415,128,'AB → A + B',20)+label(280,202,'Check the identities on each side.',14))},
  balance:{title:'Conservation of atoms',description:'Two water molecules contain four hydrogen atoms and two oxygen atoms.',svg:frame('Balanced water equation and atom counts',
    label(280,28,'2H₂ + O₂ → 2H₂O',21)+box(26,45,230,130)+box(304,45,230,130)+
    atom(74,83,10,'#d7eae2')+atom(92,83,10,'#d7eae2')+atom(74,114,10,'#d7eae2')+atom(92,114,10,'#d7eae2')+
    atom(155,98,16,'#e38c6a')+atom(183,98,16,'#e38c6a')+water(375,93)+water(460,93)+
    label(141,157,'H: 4 · O: 2')+label(419,157,'H: 4 · O: 2')+arrow(266,110)+label(280,203,'Each element has the same count on both sides.',14))},
  ratio:{title:'Mole ratios from coefficients',description:'The water reaction relates hydrogen, oxygen and water in a 2 to 1 to 2 ratio.',svg:frame('Mole ratio 2 to 1 to 2',
    label(280,32,'2H₂ + O₂ → 2H₂O',22)+box(24,65,140,98)+box(209,65,140,98)+box(394,65,140,98)+
    label(94,102,'2 mol H₂',19)+label(279,102,'1 mol O₂',19)+label(464,102,'2 mol H₂O',19)+
    label(94,138,'reactant',14)+label(279,138,'reactant',14)+label(464,138,'product',14)+label(280,199,'The coefficients give the mole ratio 2 : 1 : 2.',15))},
  mass:{title:'Stoichiometry conversion path',description:'Convert the given mass to moles, use the coefficient ratio, then convert to target mass.',svg:frame('Mass to mass conversion path',
    label(280,30,'Mass-to-mass conversion',20)+[0,1,2,3].map(i=>box(12+i*139,70,119,82)).join('')+
    label(72,102,'grams A')+label(211,102,'moles A')+label(350,102,'moles B')+label(489,102,'grams B')+
    [0,1,2].map(i=>arrow(132+i*139,111)).join('')+label(140,181,'÷ M(A)',13)+label(280,181,'× ratio',13)+label(419,181,'× M(B)',13))},
  limiting:{title:'Limiting reactant',description:'For 2H₂ + O₂, four hydrogen molecules use two oxygen molecules; a third oxygen molecule remains.',svg:frame('Limiting reactant particle example',
    label(280,27,'4H₂ + 3O₂ → 4H₂O + O₂ left',18)+box(16,45,250,136)+box(294,45,250,136)+
    [0,1,2,3].map(i=>atom(42+i*26,83,8,'#d7eae2')+atom(55+i*26,83,8,'#d7eae2')).join('')+
    [0,1,2].map(i=>atom(46+i*39,132,11,'#e38c6a')+atom(64+i*39,132,11,'#e38c6a')).join('')+
    [0,1,2,3].map(i=>water(318+(i%2)*53,76+Math.floor(i/2)*51)).join('')+atom(470,112,10,'#e38c6a')+atom(489,112,10,'#e38c6a')+
    label(140,167,'starting molecules',13)+label(419,167,'water + leftover O₂',13)+arrow(267,112))},
  energy:{title:'Reaction energy',description:'An exothermic reaction ends at a lower energy than it starts; an endothermic reaction ends higher.',svg:frame('Exothermic and endothermic energy levels',
    label(280,25,'Energy levels of reactants and products',17)+
    '<path d="M35 43v140h218M306 43v140h218" fill="none" stroke="#657b80" stroke-width="2"/><path d="M48 75h72l48 76h73M319 150h70l48-75h73" fill="none" stroke="#267d78" stroke-width="3"/>'+
    label(139,207,'Exothermic',15)+label(416,207,'Endothermic',15)+label(75,65,'start',12)+label(210,145,'end',12)+label(350,143,'start',12)+label(484,65,'end',12))},
  solution:{title:'Molarity of a solution',description:'Molarity is moles of solute per liter of solution. Half a liter at 2 mol/L contains 1 mol.',svg:frame('Molarity and solution volume',
    label(280,30,'Molarity = moles of solute ÷ liters of solution',17)+box(35,53,230,116)+box(295,53,230,116)+
    label(150,89,'2 mol/L',20)+label(150,124,'× 0.5 L',17)+label(410,100,'= 1 mol',21)+label(410,136,'of solute',15)+label(280,201,'Use the total solution volume in liters.',14))},
  yield:{title:'Percent yield',description:'Percent yield compares the actual product collected with the theoretical maximum.',svg:frame('Percent yield calculation',
    label(280,30,'Percent yield = actual ÷ theoretical × 100',18)+box(25,60,155,106)+box(202,60,155,106)+box(379,60,155,106)+
    label(102,101,'8 g actual')+label(279,101,'10 g theoretical',15)+label(456,101,'80% yield',19)+label(280,201,'Compare masses in the same units.',14))},
  gas:{title:'Gas volume at fixed conditions',description:'At the same temperature and pressure, ideal gas volumes follow mole ratios.',svg:frame('Gas volumes and mole ratios',
    label(280,28,'2H₂(g) + O₂(g) → 2H₂O(g)',19)+box(20,57,155,110)+box(203,57,155,110)+box(386,57,155,110)+
    label(97,99,'2 L H₂')+label(280,99,'1 L O₂')+label(463,99,'2 L H₂O(g)')+label(280,201,'Ideal gases at the same temperature and pressure.',14))},
  particles:{title:'Moles and particles',description:'One mole contains approximately 6.022 × 10²³ specified entities.',svg:frame('Mole to particle conversion',
    label(280,28,'From moles to particles',20)+box(30,60,220,110)+box(310,60,220,110)+label(140,111,'1 mol',21)+arrow(265,112)+
    label(420,105,'6.022 × 10²³',18)+label(420,136,'specified entities',14)+label(280,200,'Name the entity being counted.',14))},
  rates:{title:'Reaction rate',description:'A steeper concentration-time line indicates a faster change in concentration.',svg:frame('Reaction rate graph',
    label(280,27,'Change in concentration over time',18)+'<path d="M75 43v135h405" fill="none" stroke="#657b80" stroke-width="2"/><path d="M78 173 254 54 423 54" fill="none" stroke="#267d78" stroke-width="3"/><path d="M78 173 420 102" fill="none" stroke="#b0793e" stroke-width="3"/>'+
    label(336,48,'faster',14)+label(440,96,'slower',14)+label(279,204,'time →',14))}
});
