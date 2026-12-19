import 'dart:async';

/// Runs [work] at start and on an interval; never two runs at once.
class SyncLoop {
  final Future<void> Function() work;
  final Duration interval;
  Timer? _timer;
  Future<void>? _running;

  SyncLoop(this.work, {this.interval = const Duration(minutes: 15)});

  void start() {
    stop();
    _timer = Timer.periodic(interval, (_) => run());
    run();
  }

  void stop() => _timer?.cancel();

  Future<void> run() => _running ??= Future.sync(work).whenComplete(() => _running = null);
}

/// Runs tasks one after another, in the order asked for.
class Serial {
  Future<void> _tail = Future.value();

  Future<T> run<T>(Future<T> Function() task) {
    final next = _tail.then((_) => task());
    _tail = next.then<void>((_) {}, onError: (_) {});
    return next;
  }
}
