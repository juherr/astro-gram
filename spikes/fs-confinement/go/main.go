// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

// Go's os.Root (Go 1.24+) as the API reference of the #169 spike.
//
//	osroot read <root>          reads the JSON array of paths on stdin, prints a JSON array:
//	                            the content read, or "!" and the error
//	osroot race <root> <path> <n>  reads <path> n times, prints the JSON counts of each answer
//	osroot walk <root>          lists the files of fs.WalkDir over root.FS(), as a JSON array
package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"strconv"
	"syscall"
)

func read(root *os.Root, name string) string {
	// Non-blocking, as @osdlc/path-guard opens: a FIFO must not hang the probe.
	f, err := root.OpenFile(name, os.O_RDONLY|syscall.O_NONBLOCK, 0)
	if err != nil {
		return "!" + reason(err)
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		return "!" + reason(err)
	}
	if !info.Mode().IsRegular() {
		return "!not-regular"
	}
	content, err := io.ReadAll(f)
	if err != nil {
		return "!" + reason(err)
	}
	return string(content)
}

func reason(err error) string {
	var errno syscall.Errno
	if errors.As(err, &errno) {
		switch errno {
		case syscall.ENOENT:
			return "ENOENT"
		case syscall.ELOOP:
			return "ELOOP"
		case syscall.EISDIR:
			return "EISDIR"
		}
	}
	var pathErr *os.PathError
	if errors.As(err, &pathErr) {
		return pathErr.Err.Error()
	}
	return err.Error()
}

func main() {
	if len(os.Args) < 3 {
		fmt.Fprintln(os.Stderr, "usage: osroot read|walk <root> | osroot race <root> <path> <n>")
		os.Exit(2)
	}
	root, err := os.OpenRoot(os.Args[2])
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	defer root.Close()
	switch os.Args[1] {
	case "read":
		var names []string
		if err := json.NewDecoder(os.Stdin).Decode(&names); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		out := make([]string, len(names))
		for i, name := range names {
			out[i] = read(root, name)
		}
		json.NewEncoder(os.Stdout).Encode(out)
	case "race":
		n, _ := strconv.Atoi(os.Args[4])
		counts := map[string]int{}
		for i := 0; i < n; i++ {
			counts[read(root, os.Args[3])]++
		}
		json.NewEncoder(os.Stdout).Encode(counts)
	case "walk":
		files := []string{}
		fs.WalkDir(root.FS(), ".", func(path string, d fs.DirEntry, err error) error {
			if err == nil && !d.IsDir() {
				files = append(files, path)
			}
			return nil
		})
		json.NewEncoder(os.Stdout).Encode(files)
	}
}
