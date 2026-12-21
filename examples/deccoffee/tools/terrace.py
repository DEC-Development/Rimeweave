"""Low stream-side seating. Y=0 is the café floor, +X points out of the door."""
from itertools import product

# Trunk and crown centers in the source are sometimes a fraction of a block apart.
def clearing(x, z):
    return 8 <= x <= 18 and -5 <= z <= 6


def terrace(world, register, put):
    oak, walnut, bark = 'Quarter sawn oak', 'Fumed walnut', 'Smoked oak'
    brass, steel, linen = 'Satin brass', 'Blackened steel', 'Ivory'
    built = set()

    def place(x, y, z, name):
        built.add((x,y,z))
        put((x,y,z), name)

    def relocate(xs, zs, dx, dz):
        for x,z,y in product(xs,zs,(-1,0)):
            old = x,y,z
            assert world[old].startswith('deccoffee:piece_')
            new = x+dx,y,z+dz
            assert not world.get(new,'').startswith('deccoffee:piece_')
            world[new] = world.pop(old)
            built.add(new)

    # Keep the original fishing plaque and stone lantern on the bank.
    relocate((14,15),(0,),0,-5)
    relocate((14,15),(3,4),0,2)
    for y in (0,1):
        world.pop((9,y,0))  # open one bay of the gallery fence
    for x in (8,9):
        place(x,-1,0,'patio_threshold')

    register('patio_threshold','门槛',[(0,5,0,16,9,16,walnut),(0,14,0,16,2,16,bark)],solid_top=16)
    for name,title,top in [('deck','临溪木台',bark),('edge','木台包边',walnut),('crossing','溪桥',oak)]:
        parts=[(0,5,0,16,7,16,walnut),(0,12,0,16,4,16,top)]
        if name=='crossing':
            parts=[(1,0,1,3,13,3,walnut),(1,0,12,3,13,3,walnut),
                   (0,12,0,16,4,16,bark),(0,13,0,16,3,1,oak),(0,13,15,16,3,1,oak)]
        register('patio_'+name,title,parts,show=True,solid_top=16)

    # A continuous level path, with a lower step out into the clearing.
    for x,z in product(range(10,13),(0,1)):
        place(x,-1,z,'patio_crossing')
    for x,z in product(range(13,19),range(-4,5)):
        outer=x in (13,18) or z in (-4,4)
        if x in (13,18) and z in (-4,4): continue
        place(x,-1,z,'patio_edge' if outer else 'patio_deck')
    register('patio_step','木阶',[(0,0,0,16,12,16,bark),(0,12,0,16,1,16,oak)])
    for z in (-1,0,1):
        place(19,-1,z,'patio_step')

    # Slatted benches with upholstered seats and two sets of cups.
    seat=[(1,0,2,2,7,10,walnut),(13,0,2,2,7,10,walnut),
          (0,6,1,16,2,12,oak),(1,8,3,14,1,9,'Saddle leather'),
          (1,8,1,2,8,2,walnut),(13,8,1,2,8,2,walnut),
          (0,10,2,16,2,2,oak),(0,13,2,16,2,2,oak)]
    for side in (-1,1):
        name='patio_bench_'+('north' if side<0 else 'south')
        parts=[(x,y,z if side<0 else 16-z-c,a,b,c,m) for x,y,z,a,b,c,m in seat]
        register(name,'溪畔长椅',parts,show=True)
        for x in range(14,18):place(x,0,-4 if side<0 else 4,name)
    table=[(3,0,3,10,1,10,steel),(7,1,7,2,9,2,brass),
           (0,10,0,16,2,16,oak),(1,12,2,6,.5,6,linen),
           (2,12.5,3,4,3,4,linen),(3,15.5,4,2,.25,2,walnut),
           (6,13.5,4,1.5,1,2,linen),(9,12,9,6,.5,6,linen),
           (10,12.5,10,4,3,4,linen),(11,15.5,11,2,.25,2,walnut)]
    register('patio_table','双人咖啡桌',table,show=True)
    for z in (-3,3):
        for x in (14,17):place(x,0,z,'patio_table')

    planter=[(1,0,1,14,6,14,walnut),(0,5,0,16,2,16,oak),
             (1,7,1,14,3,14,'Moonvine / Myrtle'),(4,10,3,9,2,9,'Moonvine / Lime')]
    for x,y,z,m in [(3,10,2,'Bell • iris'),(7,12,7,'Bell • pearl'),(10,10,12,'Rhododendron')]:
        planter.extend([(x-1,y,z,5,2,3,m),(x,y,z-1,3,2,5,m),(x+1,y+2,z+1,1,1,1,brass)])
    register('patio_planter','杜鹃花箱',planter,show=True)
    bollard=[(3,0,3,10,2,10,'River basalt'),(6,2,6,4,6,4,walnut),
             (4,8,4,8,1,8,steel),(5,9,5,6,5,6,'Opal'),(4,14,4,8,1,8,steel),
             (7,15,7,2,1,2,brass)]
    for x,z in product((4,11),repeat=2):bollard.append((x,9,z,1,5,1,steel))
    register('patio_light','露台矮灯',bollard,light=13,show=True)
    for x in (13,18):
        for z in (-3,-2,2,3):place(x,0,z,'patio_light' if abs(z)==2 else 'patio_planter')
    return built
