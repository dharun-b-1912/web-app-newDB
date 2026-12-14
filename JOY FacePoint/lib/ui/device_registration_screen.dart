import 'package:flutter/material.dart';

import '../core/models/terminal_models.dart';
import '../core/services/registration_service.dart';
import 'brand.dart';
import 'motion.dart';
import 'onboarding_widgets.dart';
import 'theme.dart';

/// Screen 03, route `/device-registration`.
///
/// The server identifies a terminal by its provisioned key alone, so that is the
/// only field: it has no organization code or device name to check.
class DeviceRegistrationScreen extends StatefulWidget {
  final DeviceMode? mode;
  final Future<Registration> Function(String key) register;
  final bool preview;

  /// `deviceModel` and `androidSdk` from the platform; empty when unknown.
  final Map<String, dynamic> device;
  final String version;
  final VoidCallback onQr;
  final VoidCallback onDone;

  const DeviceRegistrationScreen({
    super.key,
    required this.mode,
    required this.register,
    required this.preview,
    required this.device,
    required this.onQr,
    required this.onDone,
    this.version = const String.fromEnvironment('FLUTTER_BUILD_NAME'),
  });

  @override
  State<DeviceRegistrationScreen> createState() => _DeviceRegistrationScreenState();
}

class _DeviceRegistrationScreenState extends State<DeviceRegistrationScreen> {
  final _key = TextEditingController();
  bool _hidden = true;
  bool _busy = false;
  String? _previewNote;
  RegistrationError? _error;
  Registration? _result;

  @override
  void dispose() {
    _key.dispose();
    super.dispose();
  }

  bool get _canSubmit => !_busy && _key.text.trim().isNotEmpty;

  Future<void> _submit() async {
    if (!_canSubmit) return;
    FocusScope.of(context).unfocus();
    if (widget.preview) {
      setState(() => _previewNote = 'Preview: nothing is sent and no device is registered.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final result = await widget.register(_key.text);
      _key.clear();
      if (mounted) setState(() => _result = result);
    } on RegistrationError catch (e) {
      if (mounted) setState(() => _error = e);
    } catch (_) {
      if (mounted) setState(() => _error = const RegistrationError(RegistrationFailure.server));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _edited() => setState(() {
        _error = null;
        _previewNote = null;
      });

  @override
  Widget build(BuildContext context) {
    final mode = widget.mode;
    final List<Widget> body;
    if (mode == null) {
      body = [
        const Text('Choose a device mode first.', style: TextStyle(color: Colors.white, fontSize: 16)),
        const SizedBox(height: 16),
        FilledButton(onPressed: () => Navigator.of(context).maybePop(), child: const Text('Back')),
      ];
    } else if (_result != null) {
      body = _success(_result!, mode);
    } else {
      body = _form(mode);
    }

    return PopScope(
      // Leaving mid-request would hide whether the device got registered.
      canPop: !_busy,
      child: Scaffold(
        backgroundColor: FacePointColors.navy,
        body: Stack(
          fit: StackFit.expand,
          children: [
            const FactoryBackdrop(lamps: false, child: SizedBox.expand()),
            SafeArea(
              child: Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 520),
                  child: Column(
                    children: [
                      const OnboardingHeader(step: 2),
                      Expanded(
                        child: ListView(
                          padding: const EdgeInsets.fromLTRB(18, 18, 18, 18),
                          children: [
                            const Text('Register Your Device',
                                style: TextStyle(fontSize: 26, fontWeight: FontWeight.w800, color: Colors.white)),
                            const SizedBox(height: 6),
                            const Text('Connect this device securely to your organization.',
                                style: TextStyle(color: FacePointColors.supporting)),
                            const SizedBox(height: 16),
                            ...body,
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  List<Widget> _form(DeviceMode mode) => [
        Entrance(index: 1, child: _ModeChip(mode: mode)),
        const SizedBox(height: 16),
        Entrance(index: 2, child: _keyField()),
        if (_error != null)
          Entrance(
            child: _Panel(
              color: FacePointColors.error,
              child: Semantics(
                liveRegion: true,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(_error!.title, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800)),
                    const SizedBox(height: 4),
                    Text(_error!.help, style: const TextStyle(color: FacePointColors.supporting, fontSize: 13)),
                  ],
                ),
              ),
            ),
          ),
        const SizedBox(height: 14),
        Entrance(
          index: 3,
          child: FilledButton(
            onPressed: _canSubmit ? _submit : null,
            style: FilledButton.styleFrom(
              disabledBackgroundColor: Colors.white12,
              disabledForegroundColor: Colors.white38,
            ),
            child: _busy
                ? const Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      SizedBox(
                          width: 18,
                          height: 18,
                          child: CircularProgressIndicator(strokeWidth: 2.5, color: Colors.white70)),
                      SizedBox(width: 12),
                      Flexible(child: Text('Waiting for server confirmation…')),
                    ],
                  )
                : const Text('Register Device'),
          ),
        ),
        if (_previewNote != null) ...[
          const SizedBox(height: 10),
          Text(_previewNote!, textAlign: TextAlign.center, style: const TextStyle(color: FacePointColors.warning)),
        ],
        if (widget.preview) ...[
          const SizedBox(height: 10),
          const Text('Preview: nothing is sent to a server.',
              textAlign: TextAlign.center, style: TextStyle(color: FacePointColors.supporting, fontSize: 12)),
          TextButton(
            onPressed: widget.onDone,
            style: TextButton.styleFrom(foregroundColor: FacePointColors.cyan),
            child: const Text('Continue to kiosk preview'),
          ),
        ],
        const SizedBox(height: 12),
        Entrance(
          index: 4,
          child: _Panel(
            color: Colors.white24,
            onTap: _busy ? null : widget.onQr,
            child: const Row(
              children: [
                Icon(Icons.qr_code_scanner, color: FacePointColors.cyan, size: 30),
                SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('Register using QR Code',
                          style: TextStyle(color: Colors.white, fontWeight: FontWeight.w700)),
                      SizedBox(height: 2),
                      Text('The server cannot check codes yet',
                          style: TextStyle(color: FacePointColors.supporting, fontSize: 12)),
                    ],
                  ),
                ),
                Icon(Icons.chevron_right, color: Colors.white54),
              ],
            ),
          ),
        ),
        const SizedBox(height: 12),
        Entrance(index: 5, child: _deviceInfo(mode)),
      ];

  Widget _keyField() {
    OutlineInputBorder border(Color color, [double width = 1]) => OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: BorderSide(color: color, width: width),
        );
    return TextField(
      controller: _key,
      enabled: !_busy,
      obscureText: _hidden,
      autocorrect: false,
      enableSuggestions: false,
      keyboardType: TextInputType.visiblePassword,
      textInputAction: TextInputAction.done,
      onChanged: (_) => _edited(),
      onSubmitted: (_) => _submit(),
      style: const TextStyle(color: Colors.white),
      cursorColor: FacePointColors.cyan,
      decoration: InputDecoration(
        labelText: 'Registration key *',
        hintText: 'Enter secure registration key',
        helperText: 'The terminal key issued when this device was provisioned.',
        helperMaxLines: 2,
        labelStyle: const TextStyle(color: FacePointColors.supporting),
        floatingLabelStyle: const TextStyle(color: FacePointColors.cyan),
        hintStyle: const TextStyle(color: Colors.white38),
        helperStyle: const TextStyle(color: FacePointColors.supporting),
        filled: true,
        fillColor: const Color(0xB3102C4C),
        enabledBorder: border(_error == null ? Colors.white24 : FacePointColors.error),
        focusedBorder: border(_error == null ? FacePointColors.cyan : FacePointColors.error, 2),
        disabledBorder: border(Colors.white12),
        suffixIcon: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (_key.text.isNotEmpty && !_busy)
              IconButton(
                tooltip: 'Clear',
                color: Colors.white54,
                icon: const Icon(Icons.close),
                onPressed: () {
                  _key.clear();
                  _edited();
                },
              ),
            IconButton(
              tooltip: _hidden ? 'Show key' : 'Hide key',
              color: Colors.white70,
              icon: Icon(_hidden ? Icons.visibility : Icons.visibility_off),
              onPressed: () => setState(() => _hidden = !_hidden),
            ),
          ],
        ),
      ),
    );
  }

  Widget _deviceInfo(DeviceMode mode) {
    final model = widget.device['deviceModel'];
    final sdk = widget.device['androidSdk'];
    return _Panel(
      color: Colors.white12,
      child: Column(
        children: [
          _Line('Device model', '${model ?? 'Unknown'}'),
          _Line('Android version', sdk == null ? 'Unknown' : 'SDK $sdk'),
          _Line('App version', widget.version.isEmpty ? 'Unknown' : widget.version),
          _Line('Device mode', mode.label),
        ],
      ),
    );
  }

  List<Widget> _success(Registration result, DeviceMode mode) => [
        const Center(child: ResultBadge(color: FacePointColors.success, icon: Icons.check, drawCheck: true)),
        const SizedBox(height: 12),
        const Text('Device registered',
            textAlign: TextAlign.center,
            style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: Colors.white)),
        const SizedBox(height: 16),
        _Panel(
          color: FacePointColors.success,
          child: Column(
            children: [
              _Line('Organization', result.organizationName),
              _Line('Location', result.workLocationName),
              _Line('Terminal', result.serialNumber),
              _Line('Mode', mode.label),
            ],
          ),
        ),
        const SizedBox(height: 14),
        FilledButton(onPressed: widget.onDone, child: const Text('Continue')),
      ];
}

class _ModeChip extends StatelessWidget {
  final DeviceMode mode;
  const _ModeChip({required this.mode});

  @override
  Widget build(BuildContext context) => _Panel(
        color: FacePointColors.cyan,
        child: Row(
          children: [
            Icon(mode == DeviceMode.factoryKiosk ? Icons.factory_outlined : Icons.smartphone,
                color: FacePointColors.cyan),
            const SizedBox(width: 12),
            Expanded(
              child: Text(mode.label, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700)),
            ),
          ],
        ),
      );
}

class _Panel extends StatelessWidget {
  final Color color;
  final Widget child;
  final VoidCallback? onTap;
  const _Panel({required this.color, required this.child, this.onTap});

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(top: 2),
        child: Material(
          color: const Color(0xB3102C4C),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16), side: BorderSide(color: color)),
          child: InkWell(
            borderRadius: BorderRadius.circular(16),
            onTap: onTap,
            child: Padding(padding: const EdgeInsets.all(14), child: child),
          ),
        ),
      );
}

class _Line extends StatelessWidget {
  final String label;
  final String value;
  const _Line(this.label, this.value);

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 3),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(child: Text(label, style: const TextStyle(color: FacePointColors.supporting, fontSize: 13))),
            const SizedBox(width: 10),
            Expanded(
              child: Text(value,
                  textAlign: TextAlign.right, style: const TextStyle(color: Colors.white, fontSize: 13)),
            ),
          ],
        ),
      );
}
