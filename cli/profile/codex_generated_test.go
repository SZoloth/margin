package profile

import (
	"os"
	"path/filepath"
	"testing"
)

func TestWriteCodexAgentsMD_SkipsGeneratedFile(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	if err := os.MkdirAll(filepath.Join(home, ".codex"), 0755); err != nil {
		t.Fatal(err)
	}
	path := CodexAgentsMDPath()
	original := generatedMarker + "\n\n# Rules\n"
	if err := os.WriteFile(path, []byte(original), 0644); err != nil {
		t.Fatal(err)
	}
	if err := writeCodexAgentsMD(FormatCodexAgentsMD(nil, nil)); err != nil {
		t.Fatal(err)
	}
	got, _ := os.ReadFile(path)
	if string(got) != original {
		t.Fatalf("generated file was modified:\n%s", got)
	}
}
