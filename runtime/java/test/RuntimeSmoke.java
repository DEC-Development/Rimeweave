import dev.rimeweave.Runtime;
import java.util.ArrayList;
import java.util.List;

public class RuntimeSmoke {
    public static void main(String[] args) {
        List<String> output = new ArrayList<>();
        Runtime.Player player = new Runtime.Player() {
            public String id() { return "uuid"; }
            public String name() { return "Alex"; }
            public void sendMessage(String text) { output.add("player:" + text); }
            public void runCommand(String command) { output.add("command:" + command); }
        };
        Runtime.Host host = new Runtime.Host() {
            public List<? extends Runtime.Player> players() { return List.of(player); }
            public void sendMessage(String text) { output.add("world:" + text); }
        };
        Runtime runtime = new Runtime(host, """
            var api = globalThis.__rimeweaveNative;
            var count = 0;
            var timer = api.system.runInterval(function() {
                count++;
                var players = api.world.getPlayers();
                players[0].sendMessage(players[0].name + ":" + count);
                if (count === 2) { players[0].runCommand("say ok"); api.system.clearRun(timer); }
            }, 2);
            api.world.sendMessage("started");
            """);
        for (int i = 0; i < 6; i++) runtime.tick();
        List<String> expected = List.of("world:started", "player:Alex:1", "player:Alex:2", "command:say ok");
        if (!output.equals(expected)) throw new AssertionError(output);
        System.out.println("QuickJS runtime and mocked native host passed");
    }
}
