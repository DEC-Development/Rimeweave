export const at = { anchor_from: "top_left", anchor_to: "top_left" };
export const slot = 18;
export const view = (
  source_property_name: string,
  target_property_name = "#visible",
  source_control_name?: string,
) => ({
  binding_type: "view",
  source_property_name,
  target_property_name,
  ...(source_control_name ? { source_control_name } : {}),
  binding_condition: "always",
});
