# Generate a separate test workspace alongside Expo's unmodified project.
require 'xcodeproj'
Dir.chdir(File.expand_path('../../ios', __dir__))
device = ENV['MARS_QA_DEVICE_BUILD'] == '1'
alerts = ENV['MARS_QA_DEVICE_ALERTS'] == '1'
abort 'Device alerts require the physical QA target' if alerts && !device
platform = device ? 'iphoneos' : 'iphonesimulator'
name = alerts ? 'MarsAlertsQA' : (device ? 'MarsDeviceQA' : 'MarsQA')
qa = name + '.xcodeproj'
# Support both the renamed project and an existing pre-Build 6 QA workspace.
target_name = File.directory?('Terraformars.xcodeproj') ? 'Terraformars' : 'MarsTable'
project = Xcodeproj::Project.open("#{target_name}.xcodeproj")
app = project.targets.find { |t| t.name == target_name } or abort 'Run Expo iOS prebuild first'
info = Xcodeproj::Plist.read_from_path("#{target_name}/Info.plist")
info['CFBundleDisplayName'] = alerts ? 'Mars Alerts QA' : 'Mars QA'
info.delete('CFBundleURLTypes')
info['NSLocalNetworkUsageDescription'] = 'Play a temporary test game on your Mac over Wi-Fi.' if device
Xcodeproj::Plist.write_to_path(info, name + '-Info.plist')
if alerts
  Xcodeproj::Plist.write_to_path({'aps-environment' => 'development'}, name + '.entitlements')
end
app.build_configurations.each do |c|
  c.build_settings['INFOPLIST_FILE'] = name + '-Info.plist'
  c.build_settings.delete('CODE_SIGN_ENTITLEMENTS')
  c.build_settings['CODE_SIGN_ENTITLEMENTS'] = name + '.entitlements' if alerts
  c.build_settings['CODE_SIGN_STYLE'] = 'Automatic'
  c.build_settings['PRODUCT_BUNDLE_IDENTIFIER'] = 'com.dennisling.marstable.qa'
  c.build_settings['SUPPORTED_PLATFORMS'] = platform
end
tests = project.new_target(:ui_test_bundle, 'MarsUITests', :ios, '16.4')
tests.add_dependency(app)
tests.add_file_references([project.main_group.new_file('../tests/native/MarsUITests.swift')])
tests.build_configurations.each do |c|
  c.build_settings.merge!(
    'PRODUCT_NAME' => tests.name, 'TEST_TARGET_NAME' => app.name, 'SWIFT_VERSION' => '5.0',
    'PRODUCT_BUNDLE_IDENTIFIER' => 'com.dennisling.marstable.qa.tests',
    'GENERATE_INFOPLIST_FILE' => 'YES', 'SUPPORTED_PLATFORMS' => platform, 'CODE_SIGN_STYLE' => 'Automatic',
    'TARGETED_DEVICE_FAMILY' => '1', 'ENABLE_USER_SCRIPT_SANDBOXING' => 'YES'
  )
end
project.save(qa)
# Buildable references in the scheme must point to the generated sibling.
project = Xcodeproj::Project.open(qa)
scheme = Xcodeproj::XCScheme.new
scheme.configure_with_targets(project.targets.find { |t| t.name == target_name },
                              project.targets.find { |t| t.name == 'MarsUITests' }, launch_target: true)
scheme.test_action.build_configuration = 'Release'
[scheme.test_action, scheme.launch_action].each do |action|
  action.xml_element.attributes['selectedDebuggerIdentifier'] = ''
  action.xml_element.attributes['selectedLauncherIdentifier'] = 'Xcode.IDEFoundation.Launcher.PosixSpawn'
end
scheme.save_as(qa, name)
Xcodeproj::Workspace.new(qa, 'Pods/Pods.xcodeproj').save_as(name + '.xcworkspace')
