// Expo config plugin for the disposable release project.
const {withXcodeProject} = require('expo/config-plugins');

module.exports = config => withXcodeProject(config, mod => {
  const project = mod.modResults;
  const id = project.getFirstTarget().firstTarget.buildConfigurationList;
  const configurations = project.pbxXCConfigurationList()[id].buildConfigurations;
  const release = configurations.map(c => project.pbxXCBuildConfigurationSection()[c.value])
    .filter(c => c.name === 'Release');
  if (release.length !== 1) throw new Error('Expected a single app Release configuration');
  Object.assign(release[0].buildSettings, {
    CODE_SIGN_STYLE: 'Manual',
    DEVELOPMENT_TEAM: '"$(TF_TEAM)"',
    CODE_SIGN_IDENTITY: '"Apple Distribution"',
    PROVISIONING_PROFILE_SPECIFIER: '"$(TF_PROFILE)"',
  });
  return mod;
});
