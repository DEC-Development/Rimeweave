# Vanilla Bedrock terrain texture stems. Foliage uses the carried/biome tint.
def tile(material):
    for key,value in MATERIALS.items():
        if material.startswith(key):return value
    raise KeyError(material)
MATERIALS={
    'Warm architectural concrete':'concrete_white','Quarter sawn oak':'planks_oak',
    'Smoked oak':'planks_spruce','Fumed walnut':'planks_big_oak','Old vine':'log_spruce',
    'Appliance':'quartz_block_side','Azalea':'azalea_leaves_flowers_opaque',
    'Bell • iris':'wool_colored_purple','Bell • lavender':'wool_colored_magenta','Bell • pearl':'wool_colored_pink',
    'Black vitreous':'concrete_black','Blackbody':'shroomlight','Blackened':'concrete_gray',
    'Blue returnable':'concrete_light_blue','Bottle green':'hardened_clay_stained_cyan',
    'Brushed nickel':'iron_block','Chocolate leather':'hardened_clay_stained_brown',
    'Cobalt':'concrete_blue','Cool':'diamond_block','Creek floor':'gravel','Damp humus':'dirt',
    'Earthenware':'hardened_clay','Foxfire':'sea_lantern','Honeycap':'shroomlight',
    'Hot':'redstone_block','Ivory':'quartz_block_top','Juniper':'wool_colored_cyan',
    'Meadow moss':'moss_block','Milk glass':'quartz_block_side','Moonvine / Jade':'leaves_oak_opaque',
    'Moonvine / Lime':'azalea_leaves_opaque','Moonvine / Myrtle':'leaves_spruce_opaque',
    'Moonvine / Sage':'leaves_birch_opaque','Moonvine / Spring':'azalea_leaves_opaque',
    'Nectar':'glowstone','Needle':'dirt_podzol_top','Opal':'shroomlight',
    'Pearl':'stone_andesite_smooth','Pillow':'moss_block','Reservoir':'concrete_light_blue',
    'Rhododendron':'wool_colored_magenta','River basalt':'stone_andesite','Saddle':'hardened_clay_stained_orange',
    'Satin brass':'gold_block','Silvered':'iron_block','Smoked bronze':'hardened_clay_stained_brown',
    'Soft black':'concrete_black','Speckled':'quartz_block_side','Spore':'glowstone',
    'Spruce bark':'log_spruce','Spruce 0':'leaves_spruce_opaque','Spruce 1':'leaves_spruce_opaque',
    'Spruce 2':'leaves_oak_opaque','Spruce 3':'leaves_birch_opaque','Spruce 4':'azalea_leaves_opaque',
    'Stipe':'planks_birch','Target':'concrete_light_blue','Tea coloured stream':'water_still',
    'Vermilion':'concrete_red','Window':'concrete_light_blue','Zinc':'iron_block'
}
