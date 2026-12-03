// WoW: Forever hotfix, December 1, 2026. https://worldofwarcraft.blizzard.com/en-us/news/24315281/
const healthPerStaminaAbove20 = 15;
// The pinned Pawn scales were calibrated when ten HP corresponded to a point of gear Stamina above 20.
const previousHealthPerStamina = 10;

function resourceChange(current, change, perPoint) {
  if (!change) return 0;
  if (!Number.isFinite(current)) return null;
  const fromAttribute = value => Math.min(value, 20) + Math.max(value - 20, 0) * perPoint;
  return fromAttribute(current + change) - fromAttribute(current);
}
function effectiveAttributeChange(current, delta, multiplier) {
  if (!delta || multiplier === 1) return delta;
  const raw = Math.ceil(current / multiplier - 1e-8);
  const integer = value => Math.floor(value * multiplier + 1e-8);
  return Number.isFinite(current) && integer(raw) === current
    ? integer(raw + delta) - current : null;
}

function healthProfile(character) {
  const overview = Array.isArray(character.stats?.overview) ? character.stats.overview : [];
  const stat = key => overview.find(row => row?.enum === key)?.value?.value;
  const specs = Array.isArray(character.specs) ? character.specs : [];
  const talents = specs.flatMap(tree => Array.isArray(tree?.talents) ? tree.talents : []);
  // Only an unconditional personal Stamina bonus is applicable outside special forms.
  const toughness = talents.find(t => t?.name === 'Toughness' && t.rank > 0);
  const bonus = toughness?.description?.match(/^Increases your Stamina by (\d+)%\.?$/);
  return {stamina:stat('STAMINA'), maximum:stat('HEALTH'),
    staminaMultiplier:1 + Number(bonus?.[1] || 0) / 100,
    healthMultiplier:character.race?.name === 'Tauren' ? 1.05 : 1};
}

function healthChange(profile, stamina, flat = 0) {
  const effective = effectiveAttributeChange(profile.stamina, stamina, profile.staminaMultiplier);
  if (effective === null) return null;
  const hp = resourceChange(profile.stamina, effective, healthPerStaminaAbove20);
  return hp === null ? null : (hp + flat) * profile.healthMultiplier;
}

// Use full precision for ranking. Round once, after applying race and direct Health, for display.
function displayedHealth(profile, stamina, flat = 0) {
  const hp = healthChange(profile, stamina, flat);
  return hp === null ? null : Math.sign(hp) * Math.round(Math.abs(hp));
}

function staminaUnits(profile, change) {
  const hp = healthChange(profile, change);
  return hp === null ? null : hp / previousHealthPerStamina;
}

module.exports = {resourceChange, effectiveAttributeChange, healthProfile, displayedHealth, staminaUnits};
