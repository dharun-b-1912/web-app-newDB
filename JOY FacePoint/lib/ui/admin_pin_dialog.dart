import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../core/services/roster_service.dart';
import 'theme.dart';

/// True once the server has accepted the admin PIN. The PIN is neither stored nor checked on the device.
Future<bool> askAdminPin(BuildContext context, Future<void> Function(String pin) unlock) async =>
    await showDialog<bool>(context: context, builder: (_) => _AdminPinDialog(unlock)) ?? false;

class _AdminPinDialog extends StatefulWidget {
  final Future<void> Function(String pin) unlock;
  const _AdminPinDialog(this.unlock);

  @override
  State<_AdminPinDialog> createState() => _AdminPinDialogState();
}

class _AdminPinDialogState extends State<_AdminPinDialog> {
  final _pin = TextEditingController();
  String? _error;
  bool _busy = false;

  @override
  void dispose() {
    _pin.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_busy || _pin.text.isEmpty) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    String? error;
    try {
      await widget.unlock(_pin.text);
    } on RosterException catch (e) {
      error = switch (e.status) {
        0 => 'The server is unavailable. Admin tools need a connection.',
        400 || 404 => 'The server does not support this check yet.',
        401 => 'This device is no longer authorized.',
        >= 500 => 'The server had a problem. Try again.',
        _ => e.message,
      };
    } catch (_) {
      error = 'Something went wrong. Try again.';
    }
    if (!mounted) return;
    if (error == null) return Navigator.of(context).pop(true);
    _pin.clear();
    setState(() {
      _busy = false;
      _error = error;
    });
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: const Text('Admin access'),
    content: Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        TextField(
          controller: _pin,
          autofocus: true,
          obscureText: true,
          enabled: !_busy,
          keyboardType: TextInputType.number,
          inputFormatters: [FilteringTextInputFormatter.digitsOnly],
          decoration: const InputDecoration(labelText: 'Admin PIN'),
          onSubmitted: (_) => _submit(),
        ),
        if (_error != null) ...[
          const SizedBox(height: 10),
          Semantics(
            liveRegion: true,
            child: Text(_error!, style: const TextStyle(color: FacePointColors.error)),
          ),
        ],
      ],
    ),
    actions: [
      TextButton(onPressed: _busy ? null : () => Navigator.of(context).pop(false), child: const Text('Cancel')),
      FilledButton(
        onPressed: _busy ? null : _submit,
        child: _busy
            ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2.5))
            : const Text('Unlock'),
      ),
    ],
  );
}
